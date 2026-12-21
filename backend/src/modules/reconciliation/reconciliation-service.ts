import { parseCsvContent } from './parsers/csv-parser.js';
import { parseOfxStatement } from './parsers/ofx-parser.js';
import type { ParsedStatementLine, ReconciliationSource } from './types.js';
import {
  createManualMatch,
  createReconciliationBatch,
  deleteSuggestedMatchesForReconciliation,
  getLineById,
  getMatchById,
  getReconciliationBatch,
  listLinesForReconciliation,
  listMatchesForReconciliation,
  listReconciliationBatches,
  markLineMatched,
  refreshBatchCounts,
  saveSuggestedMatches,
  updateMatchStatus,
} from './reconciliation-repository.js';
import { suggestMatchesForReconciliation } from './match-engine.js';
import { markInvoicePaidFromReconciliation } from '../billing/invoice-repository.js';
import { updatePaymentChargeStatus } from '../billing/payment-charge-repository.js';

export type ImportReconciliationInput = {
  tenantId: string;
  source: ReconciliationSource;
  fileName: string;
  content: string;
  bankCode?: string;
  importedBy: string;
};

async function persistImportedLines(input: {
  tenantId: string;
  source: ReconciliationSource;
  fileName: string;
  bankCode?: string;
  importedBy: string;
  parsed: ParsedStatementLine[];
}) {
  if (input.parsed.length === 0) {
    throw new Error('Nenhuma linha de crédito encontrada no extrato.');
  }

  const { batch, lines } = await createReconciliationBatch({
    tenantId: input.tenantId,
    source: input.source,
    fileName: input.fileName,
    bankCode: input.bankCode,
    importedBy: input.importedBy,
    lines: input.parsed,
  });

  const suggestions = await suggestMatchesForReconciliation(input.tenantId, batch.id, lines);
  let matches: Awaited<ReturnType<typeof saveSuggestedMatches>> = [];
  if (suggestions.length > 0) {
    matches = await saveSuggestedMatches(input.tenantId, batch.id, suggestions);
  }

  return { batch, lines, matches, suggestionCount: suggestions.length };
}

export async function importReconciliationFile(input: ImportReconciliationInput) {
  if (input.source !== 'ofx' && input.source !== 'csv') {
    throw new Error('Formato não suportado. Use ofx ou csv.');
  }

  if (input.source === 'ofx') {
    const statement = parseOfxStatement(input.content);
    return persistImportedLines({
      tenantId: input.tenantId,
      source: 'ofx',
      fileName: input.fileName,
      bankCode: input.bankCode || statement.bankCode,
      importedBy: input.importedBy,
      parsed: statement.lines,
    });
  }

  return persistImportedLines({
    tenantId: input.tenantId,
    source: 'csv',
    fileName: input.fileName,
    bankCode: input.bankCode,
    importedBy: input.importedBy,
    parsed: parseCsvContent(input.content),
  });
}

export async function importParsedReconciliation(input: {
  tenantId: string;
  source: ReconciliationSource;
  fileName: string;
  bankCode?: string;
  importedBy: string;
  lines: ParsedStatementLine[];
}) {
  return persistImportedLines({
    tenantId: input.tenantId,
    source: input.source,
    fileName: input.fileName,
    bankCode: input.bankCode,
    importedBy: input.importedBy,
    parsed: input.lines,
  });
}

export async function rerunSuggestMatches(tenantId: string, reconciliationId: string) {
  const batch = await getReconciliationBatch(tenantId, reconciliationId);
  if (!batch) throw new Error('Conciliação não encontrada.');

  await deleteSuggestedMatchesForReconciliation(tenantId, reconciliationId);
  const lines = await listLinesForReconciliation(tenantId, reconciliationId);
  const unmatched = lines.filter((l) => !l.matched);

  const suggestions = await suggestMatchesForReconciliation(tenantId, reconciliationId, unmatched);
  const matches =
    suggestions.length > 0
      ? await saveSuggestedMatches(tenantId, reconciliationId, suggestions)
      : [];

  return { batch, matches, suggestionCount: suggestions.length };
}

export async function getReconciliationDetail(tenantId: string, reconciliationId: string) {
  const batch = await getReconciliationBatch(tenantId, reconciliationId);
  if (!batch) return null;

  const [lines, matches] = await Promise.all([
    listLinesForReconciliation(tenantId, reconciliationId),
    listMatchesForReconciliation(tenantId, reconciliationId),
  ]);

  return { batch, lines, matches };
}

export async function confirmReconciliationMatch(input: {
  tenantId: string;
  reconciliationId: string;
  matchId: string;
  userId: string;
  userEmail?: string;
  reason?: string;
}) {
  const match = await getMatchById(input.tenantId, input.matchId);
  if (!match || match.reconciliationId !== input.reconciliationId) {
    throw new Error('Match não encontrado.');
  }
  if (match.status === 'confirmed') throw new Error('Match já confirmado.');
  if (match.status === 'rejected') throw new Error('Match rejeitado não pode ser confirmado.');
  if (!match.membershipInvoiceId) throw new Error('Fatura não vinculada ao match.');

  const line = await getLineById(input.tenantId, match.lineId);
  if (!line) throw new Error('Linha do extrato não encontrada.');

  const batch = await getReconciliationBatch(input.tenantId, input.reconciliationId);
  if (!batch) throw new Error('Conciliação não encontrada.');

  const paidAt = line.transactionDate;
  await markInvoicePaidFromReconciliation({
    tenantId: input.tenantId,
    invoiceId: match.membershipInvoiceId,
    paidAt,
    userId: input.userId,
    userEmail: input.userEmail,
    reconciliationId: input.reconciliationId,
    matchId: input.matchId,
    confidence: match.confidence,
    source: batch.source,
    fileName: batch.fileName,
    bankReference: line.bankReference,
    reason: input.reason,
  });

  if (match.paymentChargeId) {
    await updatePaymentChargeStatus(input.tenantId, match.paymentChargeId, 'confirmed', {
      confirmedAt: paidAt,
    });
  }

  const confirmedAt = new Date().toISOString();
  await updateMatchStatus(input.tenantId, input.matchId, {
    status: 'confirmed',
    confirmedBy: input.userId,
    confirmedAt,
    reason: input.reason,
  });
  await markLineMatched(input.tenantId, match.lineId);
  await refreshBatchCounts(input.tenantId, input.reconciliationId);

  return getMatchById(input.tenantId, input.matchId);
}

export async function rejectReconciliationMatch(
  tenantId: string,
  reconciliationId: string,
  matchId: string,
  reason?: string,
) {
  const match = await getMatchById(tenantId, matchId);
  if (!match || match.reconciliationId !== reconciliationId) {
    throw new Error('Match não encontrado.');
  }
  if (match.status === 'confirmed') throw new Error('Match confirmado não pode ser rejeitado.');

  await updateMatchStatus(tenantId, matchId, { status: 'rejected', reason });
  await refreshBatchCounts(tenantId, reconciliationId);
  return getMatchById(tenantId, matchId);
}

export async function assignManualMatch(input: {
  tenantId: string;
  reconciliationId: string;
  lineId: string;
  membershipInvoiceId: string;
  userId: string;
}) {
  const line = await getLineById(input.tenantId, input.lineId);
  if (!line || line.reconciliationId !== input.reconciliationId) {
    throw new Error('Linha não encontrada.');
  }
  if (line.matched) throw new Error('Linha já conciliada.');

  const match = await createManualMatch({
    tenantId: input.tenantId,
    reconciliationId: input.reconciliationId,
    lineId: input.lineId,
    membershipInvoiceId: input.membershipInvoiceId,
    userId: input.userId,
  });

  await refreshBatchCounts(input.tenantId, input.reconciliationId);
  return match;
}

export { listReconciliationBatches };
