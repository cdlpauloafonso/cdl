import { listInvoices } from '../billing/invoice-repository.js';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import { prisma } from '../../lib/prisma.js';
import { listConfirmedTargets } from './reconciliation-repository.js';
import type {
  FirestoreReconciliationLineDoc,
  FirestoreReconciliationMatchDoc,
  MatchConfidence,
} from './types.js';

export type MatchSuggestion = Omit<
  FirestoreReconciliationMatchDoc,
  'id' | 'created_at' | 'updated_at' | 'status' | 'confirmedBy' | 'confirmedAt'
> & { status: 'suggested' };

export type MatchInvoiceCandidate = {
  id: string;
  associateId: string;
  associateName: string;
  billingPeriod: string;
  amountCents: number;
  dueDate: string;
  status: string;
  paidAt?: string | null;
  cnpj?: string;
};

export type MatchLineInput = {
  id: string;
  transactionDate: string;
  amountCents: number;
  description: string;
  bankReference?: string;
  externalReference?: string;
};

const NAME_STOPWORDS = new Set([
  'pix',
  'recebido',
  'recebida',
  'outra',
  'enviado',
  'transferencia',
  'credito',
  'liquidacao',
  'cobranca',
  'pagamento',
  'de',
  'da',
  'do',
  'dos',
  'das',
  'ltda',
  'eireli',
  'comercio',
  'servicos',
  'servico',
]);

const OPEN_DATE_WINDOW_DAYS = 20;
const PAID_DATE_WINDOW_DAYS = 5;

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

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');
}

function nameTokens(value: string): string[] {
  return normalizeText(value)
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !NAME_STOPWORDS.has(token));
}

function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  return shorter.length >= 4 && longer.startsWith(shorter);
}

/** Quantos pedaços do nome do associado aparecem na descrição do extrato. */
export function associateNameScore(description: string, associateName: string): number {
  const descriptionTokens = nameTokens(description);
  const associateTokens = nameTokens(associateName);
  const used = new Set<number>();
  let score = 0;

  for (const associateToken of associateTokens) {
    const index = descriptionTokens.findIndex(
      (descriptionToken, tokenIndex) => !used.has(tokenIndex) && tokensMatch(descriptionToken, associateToken),
    );
    if (index >= 0) {
      used.add(index);
      score += 1;
    }
  }

  return score;
}

function invoiceFitsLine(invoice: MatchInvoiceCandidate, line: MatchLineInput): boolean {
  if (invoice.amountCents !== line.amountCents) return false;
  if (invoice.status === 'paid') {
    const anchor = invoice.paidAt || invoice.dueDate;
    const window = invoice.paidAt ? PAID_DATE_WINDOW_DAYS : OPEN_DATE_WINDOW_DAYS;
    return daysBetween(line.transactionDate, anchor) <= window;
  }
  if (invoice.status !== 'open' && invoice.status !== 'overdue') return false;
  return daysBetween(line.transactionDate, invoice.dueDate) <= OPEN_DATE_WINDOW_DAYS;
}

function hasStrongName(description: string, invoice: MatchInvoiceCandidate, peers: MatchInvoiceCandidate[]): boolean {
  const score = associateNameScore(description, invoice.associateName);
  if (score >= 2) return true;
  if (score < 1) return false;

  const matched = nameTokens(invoice.associateName).filter((token) =>
    nameTokens(description).some((descriptionToken) => tokensMatch(descriptionToken, token)),
  );
  const distinctive = matched.some((token) => token.length >= 6);
  if (!distinctive) return false;

  const sameScore = peers.filter(
    (peer) => peer.id !== invoice.id && associateNameScore(description, peer.associateName) >= score,
  );
  return sameScore.length === 0;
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

export function matchInvoiceIds(match: {
  membershipInvoiceId?: string;
  membershipInvoiceIds?: string[];
}): string[] {
  const ids = (match.membershipInvoiceIds ?? []).map((id) => id.trim()).filter(Boolean);
  if (ids.length > 0) return [...new Set(ids)];
  const single = String(match.membershipInvoiceId ?? '').trim();
  return single ? [single] : [];
}

export function assertInvoiceGroupFitsLine(
  lineAmountCents: number,
  invoices: Array<{ associateId: string; amountCents: number }>,
): void {
  if (invoices.length === 0) throw new Error('Escolha ao menos uma fatura.');
  const associates = new Set(invoices.map((invoice) => invoice.associateId));
  if (associates.size > 1) {
    throw new Error('As faturas do mesmo Pix precisam ser do mesmo associado.');
  }
  const total = invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0);
  if (total !== lineAmountCents) {
    throw new Error('A soma das faturas precisa ser igual ao valor da linha do extrato.');
  }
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

export function buildInvoiceMatchSuggestions(input: {
  lines: MatchLineInput[];
  invoices: MatchInvoiceCandidate[];
  chargeByExternalId: Map<string, { chargeId: string; invoiceId: string }>;
  reconciledInvoiceIds: Set<string>;
}): Array<{
  lineId: string;
  membershipInvoiceId: string;
  membershipInvoiceIds?: string[];
  paymentChargeId?: string;
  confidence: MatchConfidence;
}> {
  const candidates = input.invoices.filter(
    (invoice) =>
      !input.reconciledInvoiceIds.has(invoice.id) &&
      (invoice.status === 'open' || invoice.status === 'overdue' || invoice.status === 'paid'),
  );

  const suggestions: Array<{
    lineId: string;
    membershipInvoiceId: string;
    membershipInvoiceIds?: string[];
    paymentChargeId?: string;
    confidence: MatchConfidence;
  }> = [];
  const usedLineIds = new Set<string>();
  const usedInvoiceIds = new Set<string>();

  for (const line of input.lines) {
    if (usedLineIds.has(line.id)) continue;
    const refs = collectLineMatchReferences(line);
    const charge = refs.map((ref) => input.chargeByExternalId.get(ref)).find(Boolean);
    if (!charge) continue;

    const invoice = candidates.find((item) => item.id === charge.invoiceId);
    if (!invoice || usedInvoiceIds.has(invoice.id)) continue;

    suggestions.push({
      lineId: line.id,
      membershipInvoiceId: invoice.id,
      paymentChargeId: charge.chargeId,
      confidence: 'high',
    });
    usedLineIds.add(line.id);
    usedInvoiceIds.add(invoice.id);
  }

  for (const line of input.lines) {
    if (usedLineIds.has(line.id)) continue;
    const description = line.description.toLowerCase();
    const fitting = candidates.filter(
      (invoice) => !usedInvoiceIds.has(invoice.id) && invoiceFitsLine(invoice, line),
    );

    const named = fitting
      .map((invoice) => ({
        invoice,
        score: associateNameScore(line.description, invoice.associateName),
        cnpj: Boolean(invoice.cnpj && cnpjLast4InText(invoice.cnpj, description)),
      }))
      .filter((item) => item.cnpj || hasStrongName(line.description, item.invoice, fitting))
      .sort((a, b) => b.score - a.score || Number(b.cnpj) - Number(a.cnpj));

    const best = named[0];
    const runnerUp = named[1];
    if (best && (!runnerUp || best.score > runnerUp.score || (best.cnpj && !runnerUp.cnpj))) {
      suggestions.push({
        lineId: line.id,
        membershipInvoiceId: best.invoice.id,
        confidence: 'medium',
      });
      usedLineIds.add(line.id);
      usedInvoiceIds.add(best.invoice.id);
    }
  }

  for (const line of input.lines) {
    if (usedLineIds.has(line.id)) continue;
    const matching = candidates.filter(
      (invoice) => !usedInvoiceIds.has(invoice.id) && invoiceFitsLine(invoice, line),
    );
    if (matching.length !== 1) continue;

    suggestions.push({
      lineId: line.id,
      membershipInvoiceId: matching[0]!.id,
      confidence: 'low',
    });
    usedLineIds.add(line.id);
    usedInvoiceIds.add(matching[0]!.id);
  }

  // 4. Um Pix pode quitar várias mensalidades do mesmo associado.
  for (const line of input.lines) {
    if (usedLineIds.has(line.id)) continue;
    const group = findGroupedInvoiceSuggestion(line, candidates, usedInvoiceIds);
    if (!group) continue;

    suggestions.push({
      lineId: line.id,
      membershipInvoiceId: group[0]!.id,
      membershipInvoiceIds: group.map((invoice) => invoice.id),
      confidence: 'medium',
    });
    usedLineIds.add(line.id);
    for (const invoice of group) usedInvoiceIds.add(invoice.id);
  }

  return suggestions;
}

function sortInvoicesForGroup(invoices: MatchInvoiceCandidate[]): MatchInvoiceCandidate[] {
  return [...invoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
}

function subsetsSummingTo(invoices: MatchInvoiceCandidate[], targetCents: number): MatchInvoiceCandidate[][] {
  const items = sortInvoicesForGroup(invoices);
  if (items.length < 2) return [];

  if (items.length > 8) {
    const total = items.reduce((sum, invoice) => sum + invoice.amountCents, 0);
    return total === targetCents ? [items] : [];
  }

  const found: MatchInvoiceCandidate[][] = [];
  const limit = 1 << items.length;
  for (let mask = 1; mask < limit; mask += 1) {
    const picked: MatchInvoiceCandidate[] = [];
    let sum = 0;
    for (let index = 0; index < items.length; index += 1) {
      if ((mask & (1 << index)) === 0) continue;
      picked.push(items[index]!);
      sum += items[index]!.amountCents;
    }
    if (picked.length >= 2 && sum === targetCents) found.push(picked);
  }
  return found;
}

function associateIdentifiedOnLine(line: MatchLineInput, invoices: MatchInvoiceCandidate[]): boolean {
  const description = line.description.toLowerCase();
  return invoices.some((invoice) => {
    if (invoice.cnpj && cnpjLast4InText(invoice.cnpj, description)) return true;
    return hasStrongName(line.description, invoice, invoices);
  });
}

function findGroupedInvoiceSuggestion(
  line: MatchLineInput,
  candidates: MatchInvoiceCandidate[],
  usedInvoiceIds: Set<string>,
): MatchInvoiceCandidate[] | null {
  const unpaid = candidates.filter(
    (invoice) =>
      !usedInvoiceIds.has(invoice.id) && (invoice.status === 'open' || invoice.status === 'overdue'),
  );

  const byAssociate = new Map<string, MatchInvoiceCandidate[]>();
  for (const invoice of unpaid) {
    const list = byAssociate.get(invoice.associateId) ?? [];
    list.push(invoice);
    byAssociate.set(invoice.associateId, list);
  }

  const groups: MatchInvoiceCandidate[][] = [];
  for (const invoices of byAssociate.values()) {
    if (!associateIdentifiedOnLine(line, invoices)) continue;
    groups.push(...subsetsSummingTo(invoices, line.amountCents));
  }

  if (groups.length !== 1) return null;
  return groups[0] ?? null;
}

/**
 * Sugere matches linha ↔ fatura.
 * Prioridade: externalId (high) → valor+nome ou CNPJ (medium) → valor único na janela (low).
 */
export async function suggestMatchesForReconciliation(
  tenantId: string,
  reconciliationId: string,
  lines: FirestoreReconciliationLineDoc[],
  reconciledInvoiceIds?: Set<string>,
): Promise<MatchSuggestion[]> {
  const creditLines = lines.filter((line) => line.direction !== 'debit');
  const invoices = await listInvoices(tenantId);
  const reconciled = reconciledInvoiceIds ?? (await listConfirmedTargets(tenantId)).invoiceIds;
  const cnpjMap = await loadAssociateCnpjMap(
    tenantId,
    invoices.map((invoice) => invoice.associateId),
  );
  const chargeByExt = await loadPaymentChargesByExternalId(tenantId);

  const built = buildInvoiceMatchSuggestions({
    lines: creditLines,
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      associateId: invoice.associateId,
      associateName: invoice.associateName ?? '',
      billingPeriod: invoice.billingPeriod,
      amountCents: invoice.amountCents,
      dueDate: invoice.dueDate,
      status: invoice.status,
      paidAt: invoice.paidAt,
      cnpj: cnpjMap.get(invoice.associateId) ?? '',
    })),
    chargeByExternalId: chargeByExt,
    reconciledInvoiceIds: reconciled,
  });

  return built.map((suggestion) => ({
    tenantId,
    reconciliationId,
    lineId: suggestion.lineId,
    membershipInvoiceId: suggestion.membershipInvoiceId,
    membershipInvoiceIds: suggestion.membershipInvoiceIds,
    paymentChargeId: suggestion.paymentChargeId,
    confidence: suggestion.confidence,
    matchedBy: 'auto' as const,
    status: 'suggested' as const,
  }));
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
