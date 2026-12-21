import { listInvoices } from '../billing/invoice-repository.js';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import { prisma } from '../../lib/prisma.js';
import type {
  FirestoreReconciliationLineDoc,
  FirestoreReconciliationMatchDoc,
  MatchConfidence,
} from './types.js';

export type MatchSuggestion = Omit<
  FirestoreReconciliationMatchDoc,
  'id' | 'created_at' | 'updated_at' | 'status' | 'confirmedBy' | 'confirmedAt'
> & { status: 'suggested' };

function daysBetween(a: string, b: string): number {
  const da = new Date(`${a}T12:00:00`);
  const db = new Date(`${b}T12:00:00`);
  return Math.round(Math.abs(da.getTime() - db.getTime()) / (24 * 60 * 60 * 1000));
}

function onlyDigits(s: string): string {
  return s.replace(/\D/g, '');
}

function cnpjLast4InText(cnpj: string, text: string): boolean {
  const digits = onlyDigits(cnpj);
  if (digits.length < 4) return false;
  const last4 = digits.slice(-4);
  return text.includes(last4);
}

async function loadAssociateCnpjMap(
  tenantId: string,
  associateIds: string[],
): Promise<Map<string, string>> {
  const db = getAdminFirestore();
  const map = new Map<string, string>();
  if (!db) return map;

  const unique = [...new Set(associateIds)];
  for (const id of unique) {
    const snap = await db.collection('associados').doc(id).get();
    if (!snap.exists) continue;
    const cnpj = String(snap.data()?.cnpj ?? snap.data()?.documento ?? '');
    if (cnpj) map.set(id, cnpj);
  }
  return map;
}

export function collectLineMatchReferences(line: {
  bankReference?: string;
  externalReference?: string;
  description?: string;
}): string[] {
  const refs = [line.bankReference, line.externalReference]
    .map((value) => String(value ?? '').trim())
    .filter((value) => value && value !== '0');
  return [...new Set(refs)];
}

async function loadPaymentChargesByExternalId(
  tenantId: string,
): Promise<Map<string, { chargeId: string; invoiceId: string }>> {
  const map = new Map<string, { chargeId: string; invoiceId: string }>();
  const rows = await prisma.paymentCharge.findMany({
    where: { tenantId, externalId: { not: null } },
    select: { id: true, externalId: true, membershipInvoiceId: true },
  });
  for (const row of rows) {
    const ext = String(row.externalId ?? '').trim();
    const invoiceId = String(row.membershipInvoiceId ?? '').trim();
    if (ext && invoiceId) map.set(ext, { chargeId: row.id, invoiceId });
  }
  return map;
}

/**
 * Sugere matches linha ↔ fatura aberta/vencida.
 * Prioridade: externalId (high) → valor+data+CNPJ (medium) → valor+data único (low).
 */
export async function suggestMatchesForReconciliation(
  tenantId: string,
  reconciliationId: string,
  lines: FirestoreReconciliationLineDoc[],
): Promise<MatchSuggestion[]> {
  const openInvoices = await listInvoices(tenantId, { status: 'open' });
  const overdueInvoices = await listInvoices(tenantId, { status: 'overdue' });
  const candidates = [...openInvoices, ...overdueInvoices];

  const cnpjMap = await loadAssociateCnpjMap(
    tenantId,
    candidates.map((i) => i.associateId),
  );
  const chargeByExt = await loadPaymentChargesByExternalId(tenantId);

  const suggestions: MatchSuggestion[] = [];
  const usedLineIds = new Set<string>();
  const usedInvoiceIds = new Set<string>();

  // 1. High — referência externa (Pix e2e, FITID, externalId Asaas)
  for (const line of lines) {
    if (usedLineIds.has(line.id)) continue;
    const refs = collectLineMatchReferences(line);
    const charge = refs.map((ref) => chargeByExt.get(ref)).find(Boolean);
    if (!charge) continue;

    const inv = candidates.find((i) => i.id === charge.invoiceId);
    if (!inv || usedInvoiceIds.has(inv.id)) continue;

    suggestions.push({
      tenantId,
      reconciliationId,
      lineId: line.id,
      membershipInvoiceId: inv.id,
      paymentChargeId: charge.chargeId,
      confidence: 'high',
      matchedBy: 'auto',
      status: 'suggested',
    });
    usedLineIds.add(line.id);
    usedInvoiceIds.add(inv.id);
  }

  // 2. Medium — valor exato + data ±2 + CNPJ na descrição
  for (const line of lines) {
    if (usedLineIds.has(line.id)) continue;
    const desc = line.description.toLowerCase();

    for (const inv of candidates) {
      if (usedInvoiceIds.has(inv.id)) continue;
      if (inv.amountCents !== line.amountCents) continue;
      if (daysBetween(line.transactionDate, inv.dueDate) > 2) continue;

      const cnpj = cnpjMap.get(inv.associateId);
      if (!cnpj || !cnpjLast4InText(cnpj, desc)) continue;

      suggestions.push({
        tenantId,
        reconciliationId,
        lineId: line.id,
        membershipInvoiceId: inv.id,
        confidence: 'medium',
        matchedBy: 'auto',
        status: 'suggested',
      });
      usedLineIds.add(line.id);
      usedInvoiceIds.add(inv.id);
      break;
    }
  }

  // 3. Low — valor exato + data ±5, fatura única com aquele valor
  for (const line of lines) {
    if (usedLineIds.has(line.id)) continue;

    const matching = candidates.filter((inv) => {
      if (usedInvoiceIds.has(inv.id)) return false;
      if (inv.amountCents !== line.amountCents) return false;
      return daysBetween(line.transactionDate, inv.dueDate) <= 5;
    });

    if (matching.length === 1) {
      suggestions.push({
        tenantId,
        reconciliationId,
        lineId: line.id,
        membershipInvoiceId: matching[0].id,
        confidence: 'low',
        matchedBy: 'auto',
        status: 'suggested',
      });
      usedLineIds.add(line.id);
      usedInvoiceIds.add(matching[0].id);
    }
  }

  return suggestions;
}

export function confidenceLabel(confidence: MatchConfidence): string {
  switch (confidence) {
    case 'high':
      return 'Alta';
    case 'medium':
      return 'Média';
    case 'low':
      return 'Baixa';
    case 'manual':
      return 'Manual';
    default:
      return confidence;
  }
}
