import { listInvoices, getInvoiceById } from '../billing/invoice-repository.js';
import { getPendingChargeForInvoice } from '../billing/payment-charge-repository.js';
import { writeAuditLog } from '../billing/audit-log.js';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import { getCollectionRule } from './collection-rule-repository.js';
import {
  countSentToday,
  hasTimelineEntry,
  writeTimelineEntry,
} from './timeline-repository.js';
import { getOrCreatePaymentAccessToken, getValidPaymentAccessToken } from './payment-access-token.js';
import { formatAmountBRL, sendCollectionEmail } from './collection-email.js';
import { sendCollectionWhatsApp } from './collection-whatsapp.js';
import type {
  CollectionChannel,
  CollectionMilestone,
  RunCollectionsResult,
} from './types.js';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Dias corridos entre hoje e o vencimento (negativo = antes do vencimento). */
export function daysOffsetFromDue(dueDate: string, runDate: string): number {
  const due = new Date(`${dueDate}T12:00:00`);
  const today = new Date(`${runDate}T12:00:00`);
  return Math.round((today.getTime() - due.getTime()) / (24 * 60 * 60 * 1000));
}

function milestonesForOffset(
  milestones: CollectionMilestone[],
  offset: number,
): CollectionMilestone[] {
  return milestones.filter((m) => m.active && m.daysOffset === offset);
}

async function resolveAssociateContact(
  tenantId: string,
  associateId: string,
): Promise<{
  email: string;
  phone: string;
  tradeName: string;
  skipReason?: string;
  whatsappOptOut?: boolean;
} | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection('associados').doc(associateId).get();
  if (!snap.exists) return null;

  const data = snap.data()!;
  if (data.status === 'desativado' || data.ativo === false) {
    return {
      email: '',
      phone: '',
      tradeName: String(data.empresa ?? data.razao_social ?? data.nome ?? 'Associado'),
      skipReason: 'associado_inativo',
    };
  }

  const email = String(data.email ?? '').trim();
  const phone = String(
    data.whatsapp ?? data.telefone ?? data.celular ?? data.phone ?? '',
  ).trim();
  const tradeName = String(
    data.empresa ?? data.razao_social ?? data.nome ?? data.nome_fantasia ?? 'Associado',
  );
  const whatsappOptOut = Boolean(
    data.cobranca_whatsapp_opt_out ?? data.whatsapp_opt_out ?? data.optOutWhatsappCollections,
  );

  return { email, phone, tradeName, whatsappOptOut };
}

async function processChannel(input: {
  tenantId: string;
  runDate: string;
  invoice: Awaited<ReturnType<typeof listInvoices>>[number];
  milestone: CollectionMilestone;
  channel: CollectionChannel;
  sentToday: number;
  maxPerDay: number;
}): Promise<{ status: 'sent' | 'skipped' | 'failed'; reason?: string }> {
  const { tenantId, runDate, invoice, milestone, channel } = input;

  if (input.sentToday >= input.maxPerDay) {
    return { status: 'skipped', reason: 'limite_diario' };
  }

  if (await hasTimelineEntry(tenantId, invoice.id, milestone.code, channel)) {
    return { status: 'skipped', reason: 'ja_enviado' };
  }

  if (channel === 'whatsapp') {
    const associate = await resolveAssociateContact(tenantId, invoice.associateId);
    if (!associate) {
      await writeTimelineEntry({
        tenantId,
        membershipInvoiceId: invoice.id,
        associateId: invoice.associateId,
        milestoneCode: milestone.code,
        channel,
        scheduledFor: runDate,
        status: 'skipped',
        skipReason: 'associado_nao_encontrado',
      });
      return { status: 'skipped', reason: 'associado_nao_encontrado' };
    }

    if (associate.skipReason) {
      await writeTimelineEntry({
        tenantId,
        membershipInvoiceId: invoice.id,
        associateId: invoice.associateId,
        milestoneCode: milestone.code,
        channel,
        scheduledFor: runDate,
        status: 'skipped',
        skipReason: associate.skipReason,
      });
      return { status: 'skipped', reason: associate.skipReason };
    }

    if (associate.whatsappOptOut) {
      await writeTimelineEntry({
        tenantId,
        membershipInvoiceId: invoice.id,
        associateId: invoice.associateId,
        milestoneCode: milestone.code,
        channel,
        scheduledFor: runDate,
        status: 'skipped',
        skipReason: 'whatsapp_opt_out',
      });
      return { status: 'skipped', reason: 'whatsapp_opt_out' };
    }

    if (!associate.phone) {
      await writeTimelineEntry({
        tenantId,
        membershipInvoiceId: invoice.id,
        associateId: invoice.associateId,
        milestoneCode: milestone.code,
        channel,
        scheduledFor: runDate,
        status: 'skipped',
        skipReason: 'sem_telefone',
      });
      return { status: 'skipped', reason: 'sem_telefone' };
    }

    const { url } = await getOrCreatePaymentAccessToken({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
    });

    const sendResult = await sendCollectionWhatsApp({
      tenantId,
      phone: associate.phone,
      tradeName: associate.tradeName,
      billingPeriod: invoice.billingPeriod,
      dueDate: invoice.dueDate,
      amountLabel: formatAmountBRL(invoice.amountCents),
      paymentUrl: url,
      milestoneCode: milestone.code,
    });

    if (!sendResult.ok) {
      await writeTimelineEntry({
        tenantId,
        membershipInvoiceId: invoice.id,
        associateId: invoice.associateId,
        milestoneCode: milestone.code,
        channel,
        scheduledFor: runDate,
        status: 'failed',
        skipReason: sendResult.message,
      });
      return { status: 'failed', reason: sendResult.message };
    }

    await writeTimelineEntry({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
      milestoneCode: milestone.code,
      channel,
      scheduledFor: runDate,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });
    return { status: 'sent' };
  }

  if (channel === 'internal') {
    await writeAuditLog({
      tenantId,
      action: 'collections.internal_alert',
      entityType: 'membershipInvoice',
      entityId: invoice.id,
      userId: 'collections-scheduler',
      metadata: {
        milestone: milestone.code,
        associateId: invoice.associateId,
        billingPeriod: invoice.billingPeriod,
        amountCents: invoice.amountCents,
        dueDate: invoice.dueDate,
      },
    });
    await writeTimelineEntry({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
      milestoneCode: milestone.code,
      channel,
      scheduledFor: runDate,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });
    return { status: 'sent' };
  }

  if (channel !== 'email') {
    await writeTimelineEntry({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
      milestoneCode: milestone.code,
      channel,
      scheduledFor: runDate,
      status: 'skipped',
      skipReason: 'canal_nao_implementado',
    });
    return { status: 'skipped', reason: 'canal_nao_implementado' };
  }

  const associate = await resolveAssociateContact(tenantId, invoice.associateId);
  if (!associate) {
    await writeTimelineEntry({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
      milestoneCode: milestone.code,
      channel,
      scheduledFor: runDate,
      status: 'skipped',
      skipReason: 'associado_nao_encontrado',
    });
    return { status: 'skipped', reason: 'associado_nao_encontrado' };
  }

  if (associate.skipReason) {
    await writeTimelineEntry({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
      milestoneCode: milestone.code,
      channel,
      scheduledFor: runDate,
      status: 'skipped',
      skipReason: associate.skipReason,
    });
    return { status: 'skipped', reason: associate.skipReason };
  }

  if (!associate.email) {
    await writeTimelineEntry({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
      milestoneCode: milestone.code,
      channel,
      scheduledFor: runDate,
      status: 'skipped',
      skipReason: 'sem_email',
    });
    return { status: 'skipped', reason: 'sem_email' };
  }

  const { url } = await getOrCreatePaymentAccessToken({
    tenantId,
    membershipInvoiceId: invoice.id,
    associateId: invoice.associateId,
  });

  const sendResult = await sendCollectionEmail({
    to: associate.email,
    tradeName: associate.tradeName,
    billingPeriod: invoice.billingPeriod,
    dueDate: invoice.dueDate,
    amountLabel: formatAmountBRL(invoice.amountCents),
    paymentUrl: url,
    milestoneCode: milestone.code,
  });

  if (!sendResult.ok) {
    await writeTimelineEntry({
      tenantId,
      membershipInvoiceId: invoice.id,
      associateId: invoice.associateId,
      milestoneCode: milestone.code,
      channel,
      scheduledFor: runDate,
      status: 'failed',
      skipReason: sendResult.message,
    });
    return { status: 'failed', reason: sendResult.message };
  }

  await writeTimelineEntry({
    tenantId,
    membershipInvoiceId: invoice.id,
    associateId: invoice.associateId,
    milestoneCode: milestone.code,
    channel,
    scheduledFor: runDate,
    status: 'sent',
    sentAt: new Date().toISOString(),
    messageProviderRef: sendResult.providerRef,
  });
  return { status: 'sent' };
}

/** Executa a régua de cobrança para faturas em aberto ou vencidas. */
export async function runCollectionScheduler(tenantId: string, runDate?: string): Promise<RunCollectionsResult> {
  const date = runDate ?? todayIso();
  const rule = await getCollectionRule(tenantId);

  const result: RunCollectionsResult = {
    tenantId,
    runDate: date,
    processed: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    internalAlerts: 0,
    details: [],
  };

  if (!rule.enabled) return result;

  const open = await listInvoices(tenantId, { status: 'open' });
  const overdue = await listInvoices(tenantId, { status: 'overdue' });
  const invoices = [...open, ...overdue];

  let sentToday = await countSentToday(tenantId, date);
  const maxPerDay = rule.maxMessagesPerDay ?? 200;

  for (const invoice of invoices) {
    result.processed += 1;
    const offset = daysOffsetFromDue(invoice.dueDate, date);
    const milestones = milestonesForOffset(rule.milestones, offset);
    if (!milestones.length) continue;

    for (const milestone of milestones) {
      for (const channel of milestone.channels) {
        const outcome = await processChannel({
          tenantId,
          runDate: date,
          invoice,
          milestone,
          channel,
          sentToday,
          maxPerDay,
        });

        result.details.push({
          invoiceId: invoice.id,
          milestone: milestone.code,
          channel,
          status: outcome.status,
          reason: outcome.reason,
        });

        if (outcome.status === 'sent') {
          result.sent += 1;
          if (channel === 'internal') result.internalAlerts += 1;
          if (channel === 'email' || channel === 'whatsapp') sentToday += 1;
        } else if (outcome.status === 'failed') {
          result.failed += 1;
        } else {
          result.skipped += 1;
        }
      }
    }
  }

  return result;
}

/** Dados públicos para página de pagamento (sem PII sensível). */
export async function getPublicPaymentPageData(token: string) {
  const access = await getValidPaymentAccessToken(token);
  if (!access) return { expired: true as const };

  const invoice = await getInvoiceById(access.tenantId, access.membershipInvoiceId);
  if (!invoice || invoice.status === 'paid' || invoice.status === 'cancelled') {
    return { expired: true as const };
  }

  const charge = await getPendingChargeForInvoice(access.tenantId, invoice.id);

  return {
    expired: false as const,
    tradeName: invoice.associateName ?? 'Associado',
    billingPeriod: invoice.billingPeriod,
    dueDate: invoice.dueDate,
    amountCents: invoice.amountCents,
    status: invoice.status,
    paymentUrl: charge?.paymentUrl ?? null,
    pixCopyPaste: charge?.pixCopyPaste ?? null,
    barcode: charge?.barcode ?? null,
  };
}
