import type { MembershipInvoice as InvoiceRow, MembershipInvoiceStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import type { MembershipInvoiceRecord } from './types.js';
import { listMemberships } from './membership-repository.js';
import { writeAuditLog } from './audit-log.js';
import { reopenInvoiceStatus } from '../reconciliation/undo-match.js';
import { isUniqueConstraintError, parseDateOnly, toDateOnlyString } from './prisma-utils.js';

function toRecord(row: InvoiceRow): MembershipInvoiceRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    membershipId: row.membershipId,
    associateId: row.associateId,
    associateName: row.associateName,
    billingPeriod: row.billingPeriod,
    amountCents: row.amountCents,
    dueDate: toDateOnlyString(row.dueDate)!,
    status: row.status,
    paidAt: toDateOnlyString(row.paidAt),
    description: row.description,
  };
}

/** Competência YYYY-MM → vencimento no dia 10 do mesmo mês. */
export function dueDateForBillingPeriod(billingPeriod: string): string {
  const [y, m] = billingPeriod.split('-').map(Number);
  if (!y || !m) throw new Error('Competência inválida (use YYYY-MM).');
  return `${y}-${String(m).padStart(2, '0')}-10`;
}

export function currentBillingPeriod(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export async function findInvoiceByMembershipPeriod(
  tenantId: string,
  membershipId: string,
  billingPeriod: string,
): Promise<MembershipInvoiceRecord | null> {
  const row = await prisma.membershipInvoice.findUnique({
    where: { tenantId_membershipId_billingPeriod: { tenantId, membershipId, billingPeriod } },
  });
  return row ? toRecord(row) : null;
}

/** `YYYY-MM` do filtro da tela. Boleto importado guarda `sicoob-{nossoNumero}`, então o mês casa pelo vencimento. */
function dueMonthBounds(period: string): { gte: Date; lt: Date } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || month < 1 || month > 12) return null;
  return {
    gte: new Date(Date.UTC(year, month - 1, 1)),
    lt: new Date(Date.UTC(year, month, 1)),
  };
}

const OVERDUE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const lastOverdueCheckByTenant = new Map<string, number>();

async function markInvoiceOverdueThrottled(tenantId: string): Promise<void> {
  const now = Date.now();
  const last = lastOverdueCheckByTenant.get(tenantId) ?? 0;
  if (now - last < OVERDUE_CHECK_INTERVAL_MS) return;
  lastOverdueCheckByTenant.set(tenantId, now);
  await markInvoiceOverdue(tenantId);
}

export async function listInvoices(
  tenantId: string,
  filters?: {
    associateId?: string;
    status?: MembershipInvoiceStatus;
    billingPeriod?: string;
    membershipId?: string;
    dueFrom?: string;
    dueTo?: string;
  },
): Promise<MembershipInvoiceRecord[]> {
  await markInvoiceOverdueThrottled(tenantId);
  const period = filters?.billingPeriod;
  const month = period ? dueMonthBounds(period) : null;
  const dueFrom = filters?.dueFrom;
  const dueTo = filters?.dueTo;
  const rows = await prisma.membershipInvoice.findMany({
    where: {
      tenantId,
      ...(filters?.associateId ? { associateId: filters.associateId } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.membershipId ? { membershipId: filters.membershipId } : {}),
      ...(dueFrom || dueTo
        ? {
            dueDate: {
              ...(dueFrom ? { gte: parseDateOnly(dueFrom) } : {}),
              ...(dueTo ? { lte: parseDateOnly(dueTo) } : {}),
            },
          }
        : {}),
      ...(period
        ? month
          ? { OR: [{ billingPeriod: period }, { dueDate: { gte: month.gte, lt: month.lt } }] }
          : { billingPeriod: period }
        : {}),
    },
    orderBy: [{ dueDate: 'desc' }, { billingPeriod: 'desc' }],
  });
  return rows.map(toRecord);
}

export async function getInvoiceById(
  tenantId: string,
  id: string,
): Promise<MembershipInvoiceRecord | null> {
  const row = await prisma.membershipInvoice.findFirst({ where: { id, tenantId } });
  return row ? toRecord(row) : null;
}

// Catálogo de planos permanece no Firestore (fora do escopo desta migração).
async function resolvePlanAmountCents(planId: string, fallback?: number): Promise<number> {
  if (fallback != null && fallback > 0) return fallback;

  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const planSnap = await db.collection('planos').doc(planId).get();
  if (!planSnap.exists) throw new Error(`Plano ${planId} não encontrado.`);
  const data = planSnap.data()!;
  if (typeof data.amountCents === 'number' && data.amountCents > 0) return data.amountCents;

  const preco = String(data.preco ?? '0');
  const cleaned = preco.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const val = parseFloat(cleaned);
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.round(val * 100);
}

export async function createInvoiceForMembership(input: {
  tenantId: string;
  membershipId: string;
  associateId: string;
  associateName?: string;
  planId: string;
  amountCents?: number;
  billingPeriod: string;
  status?: MembershipInvoiceStatus;
}): Promise<MembershipInvoiceRecord | null> {
  const existing = await findInvoiceByMembershipPeriod(
    input.tenantId,
    input.membershipId,
    input.billingPeriod,
  );
  if (existing) return null;

  const amountCents = await resolvePlanAmountCents(input.planId, input.amountCents);
  if (amountCents <= 0) {
    throw new Error(`Valor da mensalidade inválido para membership ${input.membershipId}.`);
  }

  const dueDate = dueDateForBillingPeriod(input.billingPeriod);

  try {
    const row = await prisma.membershipInvoice.create({
      data: {
        tenantId: input.tenantId,
        membershipId: input.membershipId,
        associateId: input.associateId,
        associateName: input.associateName,
        billingPeriod: input.billingPeriod,
        amountCents,
        dueDate: parseDateOnly(dueDate),
        status: input.status ?? 'open',
        description: `Mensalidade ${input.billingPeriod}`,
      },
    });
    return toRecord(row);
  } catch (err) {
    // Corrida concorrente com a constraint única (tenantId, membershipId, billingPeriod).
    if (isUniqueConstraintError(err)) return null;
    throw err;
  }
}

export type GenerateInvoicesResult = {
  billingPeriod: string;
  created: number;
  skipped: number;
  errors: string[];
  invoiceIds: string[];
};

export async function generateMonthlyInvoices(
  tenantId: string,
  billingPeriod?: string,
  membershipIds?: string[],
): Promise<GenerateInvoicesResult> {
  const period = billingPeriod ?? currentBillingPeriod();
  if (!/^\d{4}-\d{2}$/.test(period)) {
    throw new Error('Competência inválida (use YYYY-MM).');
  }

  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const memberships = await listMemberships(tenantId, { status: 'active' });
  const targets = membershipIds?.length
    ? memberships.filter((m) => membershipIds.includes(m.id))
    : memberships;

  const result: GenerateInvoicesResult = {
    billingPeriod: period,
    created: 0,
    skipped: 0,
    errors: [],
    invoiceIds: [],
  };

  for (const membership of targets) {
    try {
      const associateSnap = await db.collection('associados').doc(membership.associateId).get();
      const associateName = associateSnap.exists
        ? String(
            associateSnap.data()?.empresa ??
              associateSnap.data()?.razao_social ??
              associateSnap.data()?.nome ??
              '',
          )
        : undefined;

      const invoice = await createInvoiceForMembership({
        tenantId,
        membershipId: membership.id,
        associateId: membership.associateId,
        associateName,
        planId: membership.planId,
        amountCents: membership.amountCents ?? undefined,
        billingPeriod: period,
      });

      if (!invoice) {
        result.skipped += 1;
        continue;
      }

      await prisma.membership.update({
        where: { id: membership.id },
        data: { nextBillingPeriod: period },
      });

      result.created += 1;
      result.invoiceIds.push(invoice.id);
    } catch (err) {
      result.errors.push(`${membership.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return result;
}

export async function markInvoiceOverdue(tenantId: string): Promise<number> {
  const today = parseDateOnly(new Date().toISOString().slice(0, 10));
  const { count } = await prisma.membershipInvoice.updateMany({
    where: { tenantId, status: 'open', dueDate: { lt: today } },
    data: { status: 'overdue' },
  });
  return count;
}

export async function markInvoicePaidManual(input: {
  tenantId: string;
  invoiceId: string;
  paidAt: string;
  userId: string;
  userEmail?: string;
  reason?: string;
}): Promise<MembershipInvoiceRecord> {
  const invoice = await getInvoiceById(input.tenantId, input.invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') throw new Error('Fatura já está quitada.');
  if (invoice.status === 'cancelled') throw new Error('Fatura cancelada não pode ser quitada.');

  const paidAt = input.paidAt.slice(0, 10);
  const row = await prisma.membershipInvoice.update({
    where: { id: invoice.id },
    data: { status: 'paid', paidAt: parseDateOnly(paidAt) },
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    action: 'billing.invoice.mark_paid',
    entityType: 'membershipInvoice',
    entityId: invoice.id,
    userId: input.userId,
    userEmail: input.userEmail,
    metadata: {
      source: 'manual',
      paidAt,
      reason: input.reason ?? '',
      amountCents: invoice.amountCents,
      billingPeriod: invoice.billingPeriod,
      associateId: invoice.associateId,
    },
  });

  return toRecord(row);
}

/** Dia do vencimento ainda conta como em aberto. Vencida é a partir do dia seguinte. */
export function isPastDue(dueDate: string): boolean {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  return dueDate.slice(0, 10) < today;
}

/** Baixa automática via webhook Asaas / consulta Sicoob. */
export async function markInvoicePaidFromWebhook(input: {
  tenantId: string;
  invoiceId: string;
  paidAt: string;
  externalPaymentId?: string;
  eventId?: string;
  source?: 'webhook' | 'sicoob-boleto' | 'sicoob-pix-agrupado';
}): Promise<MembershipInvoiceRecord> {
  const invoice = await getInvoiceById(input.tenantId, input.invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') return invoice;

  const paidAt = input.paidAt.slice(0, 10);
  const source = input.source ?? 'webhook';
  const row = await prisma.membershipInvoice.update({
    where: { id: invoice.id },
    data: { status: 'paid', paidAt: parseDateOnly(paidAt) },
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    action: 'billing.invoice.mark_paid',
    entityType: 'membershipInvoice',
    entityId: invoice.id,
    userId: source === 'webhook' ? 'asaas-webhook' : source,
    metadata: {
      source,
      paidAt,
      externalPaymentId: input.externalPaymentId ?? '',
      eventId: input.eventId ?? '',
      amountCents: invoice.amountCents,
    },
  });

  return toRecord(row);
}

/** Baixa via conciliação bancária (Fase E / Módulo Financeiro). */
export async function markInvoicePaidFromReconciliation(input: {
  tenantId: string;
  invoiceId: string;
  paidAt: string;
  userId: string;
  userEmail?: string;
  reconciliationId: string;
  matchId: string;
  confidence: string;
  source: string;
  fileName?: string;
  bankReference?: string;
  reason?: string;
}): Promise<MembershipInvoiceRecord> {
  const invoice = await getInvoiceById(input.tenantId, input.invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') throw new Error('Fatura já está quitada.');
  if (invoice.status === 'cancelled') throw new Error('Fatura cancelada não pode ser quitada.');

  const paidAt = input.paidAt.slice(0, 10);
  const row = await prisma.membershipInvoice.update({
    where: { id: invoice.id },
    data: { status: 'paid', paidAt: parseDateOnly(paidAt) },
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    action: 'billing.invoice.mark_paid',
    entityType: 'membershipInvoice',
    entityId: invoice.id,
    userId: input.userId,
    userEmail: input.userEmail,
    metadata: {
      source: 'reconciliation',
      paidAt,
      reason: input.reason ?? '',
      amountCents: invoice.amountCents,
      billingPeriod: invoice.billingPeriod,
      associateId: invoice.associateId,
      reconciliationId: input.reconciliationId,
      matchId: input.matchId,
      confidence: input.confidence,
      reconciliationSource: input.source,
      fileName: input.fileName ?? '',
      bankReference: input.bankReference ?? '',
    },
  });

  return toRecord(row);
}

/** Reabre fatura baixada por engano na conciliação. */
export async function reopenInvoiceFromReconciliation(input: {
  tenantId: string;
  invoiceId: string;
  userId: string;
  userEmail?: string;
  reconciliationId: string;
  matchId: string;
}): Promise<MembershipInvoiceRecord> {
  const invoice = await getInvoiceById(input.tenantId, input.invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status !== 'paid') return invoice;

  const today = new Date().toISOString().slice(0, 10);
  const status = reopenInvoiceStatus(invoice.dueDate, today);
  const row = await prisma.membershipInvoice.update({
    where: { id: invoice.id },
    data: { status, paidAt: null },
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    action: 'billing.invoice.reopen',
    entityType: 'membershipInvoice',
    entityId: invoice.id,
    userId: input.userId,
    userEmail: input.userEmail,
    metadata: {
      source: 'reconciliation',
      reconciliationId: input.reconciliationId,
      matchId: input.matchId,
      status,
    },
  });

  return toRecord(row);
}

let overdueTickRunning = false;

export function startOverdueWorker(intervalMs = 15 * 60 * 1000): void {
  const tick = () => {
    if (overdueTickRunning) return;
    overdueTickRunning = true;
    prisma.membershipInvoice
      .updateMany({
        where: {
          status: 'open',
          dueDate: { lt: parseDateOnly(new Date().toISOString().slice(0, 10)) },
        },
        data: { status: 'overdue' },
      })
      .then((r) => {
        if (r.count > 0) console.log(`[billing] ${r.count} fatura(s) marcada(s) como vencida(s).`);
      })
      .catch((err) => console.error('[billing] vencimento', err instanceof Error ? err.message : err))
      .finally(() => {
        overdueTickRunning = false;
      });
  };
  setInterval(tick, intervalMs);
  setTimeout(tick, 5_000);
}
