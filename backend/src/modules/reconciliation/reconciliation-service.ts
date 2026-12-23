import { parseCsvContent } from './parsers/csv-parser.js';
import { parseOfxStatement } from './parsers/ofx-parser.js';
import type { FirestoreBankReconciliationDoc, ParsedStatementLine, ReconciliationSource } from './types.js';
import {
  appendReconciliationLines,
  createManualMatch,
  createReconciliationBatch,
  deleteSuggestedMatchesForLine,
  deleteSuggestedMatchesForReconciliation,
  findLatestBatchByFileName,
  getLineById,
  getMatchById,
  getReconciliationBatch,
  listConfirmedTargets,
  listLinesForReconciliation,
  listMatchesForReconciliation,
  listReconciliationBatches,
  setReconciliationBatchAccount,
  markLineMatched,
  markLineUnmatched,
  refreshBatchCounts,
  saveSuggestedMatches,
  touchReconciliationImport,
  updateMatchStatus,
} from './reconciliation-repository.js';
import { normalizeIgnoreReason, planStatementMerge } from './statement-merge.js';
import {
  assertInvoiceGroupFitsLine,
  matchInvoiceIds,
  suggestMatchesForReconciliation,
} from './match-engine.js';
import { getInvoiceById, listInvoices, markInvoicePaidFromReconciliation, reopenInvoiceFromReconciliation } from '../billing/invoice-repository.js';
import { listAuditLogsForEntity } from '../billing/audit-log.js';
import { updatePaymentChargeStatus } from '../billing/payment-charge-repository.js';
import { createCashEntry, deleteCashEntry, listCashEntries } from '../finance/cash-book-repository.js';
import {
  clearFinanceTransactionReconciled,
  getFinanceAccount,
  getFinanceTransaction,
  listFinanceTransactions,
  markFinanceTransactionReconciled,
} from '../finance/transaction-repository.js';
import { invoiceIdsPaidByMatch } from './undo-match.js';

export type ImportReconciliationInput = {
  tenantId: string;
  source: ReconciliationSource;
  fileName: string;
  content: string;
  bankCode?: string;
  financeAccountId: string;
  importedBy: string;
};

async function resolveImportAccount(tenantId: string, financeAccountId: string) {
  const accountId = financeAccountId.trim();
  if (!accountId) throw new Error('Selecione a conta financeira do extrato.');
  const account = await getFinanceAccount(tenantId, accountId);
  if (!account) throw new Error('Conta financeira não encontrada.');
  return account;
}

async function persistImportedLines(input: {
  tenantId: string;
  source: ReconciliationSource;
  fileName: string;
  bankCode?: string;
  financeAccountId: string;
  financeAccountName: string;
  importedBy: string;
  parsed: ParsedStatementLine[];
}) {
  if (input.parsed.length === 0) {
    throw new Error('Nenhuma linha encontrada no extrato.');
  }

  if (input.source === 'api' && input.fileName) {
    const existing = await findLatestBatchByFileName(input.tenantId, 'api', input.fileName);
    if (existing) {
      if (existing.financeAccountId && existing.financeAccountId !== input.financeAccountId) {
        throw new Error('Este extrato já está vinculado a outra conta financeira.');
      }
      if (!existing.financeAccountId) {
        await setReconciliationBatchAccount({
          tenantId: input.tenantId,
          reconciliationId: existing.id,
          financeAccountId: input.financeAccountId,
          financeAccountName: input.financeAccountName,
        });
      }
      return mergeImportedLines(existing, input);
    }
  }

  const { batch, lines } = await createReconciliationBatch({
    tenantId: input.tenantId,
    source: input.source,
    fileName: input.fileName,
    bankCode: input.bankCode,
    financeAccountId: input.financeAccountId,
    financeAccountName: input.financeAccountName,
    importedBy: input.importedBy,
    lines: input.parsed,
  });

  const reconciled = await listConfirmedTargets(input.tenantId);
  const suggestions = await suggestMatchesForReconciliation(
    input.tenantId,
    batch.id,
    lines,
    reconciled.invoiceIds,
  );
  let matches: Awaited<ReturnType<typeof saveSuggestedMatches>> = [];
  if (suggestions.length > 0) {
    matches = await saveSuggestedMatches(input.tenantId, batch.id, suggestions);
  }

  return { batch, lines, matches, suggestionCount: suggestions.length, reused: false, addedCount: input.parsed.length };
}

async function mergeImportedLines(
  existing: FirestoreBankReconciliationDoc,
  input: {
    tenantId: string;
    importedBy: string;
    parsed: ParsedStatementLine[];
  },
) {
  const currentLines = await listLinesForReconciliation(input.tenantId, existing.id);
  const plan = planStatementMerge(currentLines, input.parsed);
  if (plan.additions.length > 0) {
    await appendReconciliationLines({
      tenantId: input.tenantId,
      reconciliationId: existing.id,
      lines: plan.additions,
    });
  }

  const lines = await listLinesForReconciliation(input.tenantId, existing.id);
  await touchReconciliationImport({
    tenantId: input.tenantId,
    reconciliationId: existing.id,
    importedBy: input.importedBy,
    lineCount: lines.length,
  });

  const suggested = await rerunSuggestMatches(input.tenantId, existing.id);
  await refreshBatchCounts(input.tenantId, existing.id);
  const batch = (await getReconciliationBatch(input.tenantId, existing.id)) ?? existing;
  const matches = await listMatchesForReconciliation(input.tenantId, existing.id);

  return {
    batch,
    lines,
    matches,
    suggestionCount: suggested.suggestionCount,
    reused: true,
    addedCount: plan.additions.length,
  };
}

export async function importReconciliationFile(input: ImportReconciliationInput) {
  if (input.source !== 'ofx' && input.source !== 'csv') {
    throw new Error('Formato não suportado. Use ofx ou csv.');
  }

  if (input.source === 'ofx') {
    const account = await resolveImportAccount(input.tenantId, input.financeAccountId);
    const statement = parseOfxStatement(input.content);
    return persistImportedLines({
      tenantId: input.tenantId,
      source: 'ofx',
      fileName: input.fileName,
      bankCode: input.bankCode || statement.bankCode,
      financeAccountId: account.id,
      financeAccountName: account.name,
      importedBy: input.importedBy,
      parsed: statement.lines,
    });
  }

  const account = await resolveImportAccount(input.tenantId, input.financeAccountId);
  return persistImportedLines({
    tenantId: input.tenantId,
    source: 'csv',
    fileName: input.fileName,
    bankCode: input.bankCode,
    financeAccountId: account.id,
    financeAccountName: account.name,
    importedBy: input.importedBy,
    parsed: parseCsvContent(input.content),
  });
}

export async function importParsedReconciliation(input: {
  tenantId: string;
  source: ReconciliationSource;
  fileName: string;
  bankCode?: string;
  financeAccountId: string;
  importedBy: string;
  lines: ParsedStatementLine[];
}) {
  const account = await resolveImportAccount(input.tenantId, input.financeAccountId);
  return persistImportedLines({
    tenantId: input.tenantId,
    source: input.source,
    fileName: input.fileName,
    bankCode: input.bankCode,
    financeAccountId: account.id,
    financeAccountName: account.name,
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

  const reconciled = await listConfirmedTargets(tenantId);
  const suggestions = await suggestMatchesForReconciliation(
    tenantId,
    reconciliationId,
    unmatched,
    reconciled.invoiceIds,
  );
  const matches =
    suggestions.length > 0
      ? await saveSuggestedMatches(tenantId, reconciliationId, suggestions)
      : [];

  return { batch, matches, suggestionCount: suggestions.length };
}

export async function getReconciliationDetail(tenantId: string, reconciliationId: string) {
  const batch = await getReconciliationBatch(tenantId, reconciliationId);
  if (!batch) return null;

  const [lines, matches, invoices, cashEntries] = await Promise.all([
    listLinesForReconciliation(tenantId, reconciliationId),
    listMatchesForReconciliation(tenantId, reconciliationId),
    listInvoices(tenantId),
    listCashEntries(tenantId),
  ]);

  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const cashById = new Map(cashEntries.map((entry) => [entry.id, entry]));

  return {
    batch,
    lines,
    matches: matches.map((match) => {
      const invoiceIds = matchInvoiceIds(match);
      const invoices = invoiceIds
        .map((invoiceId) => invoiceById.get(invoiceId))
        .filter((invoice): invoice is NonNullable<typeof invoice> => Boolean(invoice))
        .map((invoice) => ({
          id: invoice.id,
          associateName: invoice.associateName ?? '',
          billingPeriod: invoice.billingPeriod,
          amountCents: invoice.amountCents,
          dueDate: invoice.dueDate,
          status: invoice.status,
          paidAt: invoice.paidAt ?? null,
        }));
      const invoice = invoices[0];
      const cashEntry = match.cashEntryId ? cashById.get(match.cashEntryId) : undefined;
      return {
        ...match,
        membershipInvoiceIds: invoiceIds.length > 0 ? invoiceIds : match.membershipInvoiceIds,
        invoice: invoice ?? null,
        invoices,
        cashEntry: cashEntry
          ? {
              id: cashEntry.id,
              descricao: cashEntry.descricao,
              categoria: cashEntry.categoria,
              data: cashEntry.data,
              valor: cashEntry.valor,
              tipo: cashEntry.tipo,
            }
          : null,
      };
    }),
  };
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
  const line = await getLineById(input.tenantId, match.lineId);
  if (!line) throw new Error('Linha do extrato não encontrada.');

  const batch = await getReconciliationBatch(input.tenantId, input.reconciliationId);
  if (!batch) throw new Error('Conciliação não encontrada.');

  let settledInvoiceIds: string[] = [];
  if (match.cashEntryId || match.financeTransactionId) {
    if (match.financeTransactionId) {
      await markFinanceTransactionReconciled(input.tenantId, match.financeTransactionId, line.transactionDate);
    }
  } else {
    const invoiceIds = matchInvoiceIds(match);
    if (invoiceIds.length === 0) throw new Error('Fatura não vinculada ao match.');

    const invoices = [];
    for (const invoiceId of invoiceIds) {
      const invoice = await getInvoiceById(input.tenantId, invoiceId);
      if (!invoice) throw new Error('Fatura não encontrada.');
      invoices.push(invoice);
    }
    assertInvoiceGroupFitsLine(line.amountCents, invoices);

    const paidAt = line.transactionDate;
    for (const invoice of invoices) {
      if (invoice.status === 'paid') continue;
      settledInvoiceIds.push(invoice.id);
      await markInvoicePaidFromReconciliation({
        tenantId: input.tenantId,
        invoiceId: invoice.id,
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
    }

    if (match.paymentChargeId) {
      await updatePaymentChargeStatus(input.tenantId, match.paymentChargeId, 'confirmed', {
        confirmedAt: paidAt,
      });
    }
  }

  const confirmedAt = new Date().toISOString();
  await updateMatchStatus(input.tenantId, input.matchId, {
    status: 'confirmed',
    confirmedBy: input.userId,
    confirmedAt,
    reason: input.reason,
    settledInvoiceIds: match.cashEntryId || match.financeTransactionId ? undefined : settledInvoiceIds,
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

function isoToBrDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  if (!year || !month || !day) throw new Error('Data da linha inválida.');
  return `${day}/${month}/${year}`;
}

function paymentMethodFromDescription(description: string): 'pix' | 'cartao' | 'dinheiro' {
  const text = description.toLowerCase();
  if (text.includes('pix')) return 'pix';
  if (text.includes('visa') || text.includes('cart') || text.includes('sipag')) return 'cartao';
  return 'dinheiro';
}

export async function assignManualMatch(input: {
  tenantId: string;
  reconciliationId: string;
  lineId: string;
  membershipInvoiceId?: string;
  membershipInvoiceIds?: string[];
  cashEntryId?: string;
  cashEntryCreated?: boolean;
  financeTransactionId?: string;
  differenceReason?: string;
  userId: string;
  userEmail?: string;
}) {
  const line = await getLineById(input.tenantId, input.lineId);
  if (!line || line.reconciliationId !== input.reconciliationId) {
    throw new Error('Linha não encontrada.');
  }
  if (line.matched) throw new Error('Linha já conciliada.');

  const invoiceIds = matchInvoiceIds({
    membershipInvoiceId: input.membershipInvoiceId,
    membershipInvoiceIds: input.membershipInvoiceIds,
  });
  const cashEntryId = input.cashEntryId?.trim() ?? '';
  const financeTransactionId = input.financeTransactionId?.trim() ?? '';
  const differenceReason = input.differenceReason?.trim() ?? '';
  if (invoiceIds.length === 0 && !cashEntryId && !financeTransactionId) {
    throw new Error('Escolha uma fatura, um lançamento do livro-caixa ou uma transação.');
  }
  if ([invoiceIds.length > 0, Boolean(cashEntryId), Boolean(financeTransactionId)].filter(Boolean).length > 1) {
    throw new Error('Vincule a linha a um único destino.');
  }
  if (line.direction === 'debit' && invoiceIds.length > 0) {
    throw new Error('Saída do extrato não baixa mensalidade. Vincule um lançamento do livro-caixa.');
  }

  const reconciled = await listConfirmedTargets(input.tenantId);

  if (invoiceIds.length > 0) {
    const invoices = [];
    for (const invoiceId of invoiceIds) {
      const invoice = await getInvoiceById(input.tenantId, invoiceId);
      if (!invoice) throw new Error('Fatura não encontrada.');
      if (invoice.status === 'cancelled' || invoice.status === 'written_off' || invoice.status === 'draft') {
        throw new Error('Essa fatura não pode ser conciliada.');
      }
      if (reconciled.invoiceIds.has(invoice.id)) {
        throw new Error('Essa fatura já está vinculada a outra linha do extrato.');
      }
      invoices.push(invoice);
    }
    assertInvoiceGroupFitsLine(line.amountCents, invoices);
  }

  if (financeTransactionId) {
    const transaction = await getFinanceTransaction(input.tenantId, financeTransactionId);
    if (!transaction) throw new Error('Transação não encontrada.');
    if (reconciled.financeTransactionIds.has(transaction.id)) {
      throw new Error('Essa transação já está vinculada a outra linha do extrato.');
    }
    const expectedType = line.direction === 'debit' ? 'expense' : 'income';
    if (transaction.type !== expectedType && transaction.type !== 'transfer') {
      throw new Error(
        line.direction === 'debit'
          ? 'Saída do extrato confere com despesa ou transferência.'
          : 'Entrada do extrato confere com receita ou transferência.',
      );
    }
    const comparable = [transaction.totalAmountCents, transaction.paidAmountCents, transaction.remainingAmountCents];
    if (!comparable.includes(line.amountCents) && differenceReason.length < 3) {
      throw new Error('Informe o motivo da diferença de valor, como juros, multa, desconto ou pagamento parcial.');
    }
  }

  if (cashEntryId) {
    const entries = await listCashEntries(input.tenantId);
    const entry = entries.find((item) => item.id === cashEntryId);
    if (!entry) throw new Error('Lançamento não encontrado.');
    if (reconciled.cashEntryIds.has(entry.id)) {
      throw new Error('Esse lançamento já está vinculado a outra linha do extrato.');
    }
    const expected = line.direction === 'debit' ? 'saida' : 'entrada';
    if (entry.tipo !== expected) {
      throw new Error(
        line.direction === 'debit'
          ? 'Saída do extrato só confere com lançamento de saída.'
          : 'Entrada do extrato só confere com lançamento de entrada.',
      );
    }
  }

  await deleteSuggestedMatchesForLine(input.tenantId, input.reconciliationId, input.lineId);

  const match = await createManualMatch({
    tenantId: input.tenantId,
    reconciliationId: input.reconciliationId,
    lineId: input.lineId,
    membershipInvoiceId: invoiceIds[0],
    membershipInvoiceIds: invoiceIds.length > 1 ? invoiceIds : undefined,
    cashEntryId: cashEntryId || undefined,
    cashEntryCreated: input.cashEntryCreated,
    financeTransactionId: financeTransactionId || undefined,
    differenceReason: differenceReason || undefined,
    userId: input.userId,
  });

  return confirmReconciliationMatch({
    tenantId: input.tenantId,
    reconciliationId: input.reconciliationId,
    matchId: match.id,
    userId: input.userId,
    userEmail: input.userEmail,
    reason:
      invoiceIds.length > 1
        ? `Vínculo manual com ${invoiceIds.length} faturas`
        : invoiceIds.length === 1
          ? 'Vínculo manual com fatura'
          : financeTransactionId
            ? differenceReason
              ? `Vínculo com transação e diferença: ${differenceReason}`
              : 'Vínculo manual com transação financeira'
            : 'Vínculo manual com lançamento do livro-caixa',
  });
}

export async function registerCashEntryFromLine(input: {
  tenantId: string;
  reconciliationId: string;
  lineId: string;
  categoria: string;
  descricao?: string;
  metodoPagamento?: 'pix' | 'cartao' | 'dinheiro';
  userId: string;
  userEmail?: string;
}) {
  const line = await getLineById(input.tenantId, input.lineId);
  if (!line || line.reconciliationId !== input.reconciliationId) {
    throw new Error('Linha não encontrada.');
  }
  if (line.matched) throw new Error('Linha já conciliada.');

  const categoria = input.categoria.trim();
  if (!categoria) throw new Error('Escolha a categoria do lançamento.');

  const entry = await createCashEntry(input.tenantId, {
    data: isoToBrDate(line.transactionDate),
    descricao: (input.descricao?.trim() || line.description).slice(0, 240),
    categoria,
    tipo: line.direction === 'debit' ? 'saida' : 'entrada',
    valor: line.amountCents / 100,
    metodo_pagamento: input.metodoPagamento ?? paymentMethodFromDescription(line.description),
    status: 'confirmado',
  });

  return assignManualMatch({
    tenantId: input.tenantId,
    reconciliationId: input.reconciliationId,
    lineId: input.lineId,
    cashEntryId: entry.id,
    cashEntryCreated: true,
    userId: input.userId,
    userEmail: input.userEmail,
  });
}

export async function undoReconciliationLine(input: {
  tenantId: string;
  reconciliationId: string;
  lineId: string;
  userId: string;
  userEmail?: string;
}) {
  const line = await getLineById(input.tenantId, input.lineId);
  if (!line || line.reconciliationId !== input.reconciliationId) {
    throw new Error('Linha não encontrada.');
  }
  if (!line.matched) throw new Error('Linha ainda não está conferida.');

  const matches = await listMatchesForReconciliation(input.tenantId, input.reconciliationId);
  const match = matches.find((item) => item.lineId === input.lineId && item.status === 'confirmed');
  if (!match) throw new Error('Conferência não encontrada.');

  const linkedInvoiceIds = matchInvoiceIds(match);
  const auditPaidInvoiceIds: string[] = [];
  if (!match.settledInvoiceIds) {
    for (const invoiceId of linkedInvoiceIds) {
      const logs = await listAuditLogsForEntity(input.tenantId, 'membershipInvoice', invoiceId, 30);
      const paidHere = logs.some(
        (log) =>
          log.action === 'billing.invoice.mark_paid' &&
          String(log.metadata?.matchId ?? '') === match.id,
      );
      if (paidHere) auditPaidInvoiceIds.push(invoiceId);
    }
  }

  const reopenIds = invoiceIdsPaidByMatch({
    settledInvoiceIds: match.settledInvoiceIds,
    linkedInvoiceIds,
    auditPaidInvoiceIds,
  });
  for (const invoiceId of reopenIds) {
    await reopenInvoiceFromReconciliation({
      tenantId: input.tenantId,
      invoiceId,
      userId: input.userId,
      userEmail: input.userEmail,
      reconciliationId: input.reconciliationId,
      matchId: match.id,
    });
  }

  if (match.paymentChargeId && reopenIds.length > 0) {
    await updatePaymentChargeStatus(input.tenantId, match.paymentChargeId, 'pending');
  }

  if (match.cashEntryCreated && match.cashEntryId) {
    await deleteCashEntry(input.tenantId, match.cashEntryId);
  }

  if (match.financeTransactionId) {
    await clearFinanceTransactionReconciled(input.tenantId, match.financeTransactionId);
  }

  await updateMatchStatus(input.tenantId, match.id, {
    status: 'rejected',
    reason: 'Conferência desfeita',
  });
  await markLineUnmatched(input.tenantId, input.lineId);
  await refreshBatchCounts(input.tenantId, input.reconciliationId);
  return { reopenedInvoiceIds: reopenIds };
}

export async function ignoreReconciliationLine(input: {
  tenantId: string;
  reconciliationId: string;
  lineId: string;
  reason: string;
  userId: string;
}) {
  const line = await getLineById(input.tenantId, input.lineId);
  if (!line || line.reconciliationId !== input.reconciliationId) {
    throw new Error('Linha não encontrada.');
  }
  if (line.matched) throw new Error('Linha já conciliada.');

  const reason = normalizeIgnoreReason(input.reason);
  await deleteSuggestedMatchesForLine(input.tenantId, input.reconciliationId, input.lineId);

  const match = await createManualMatch({
    tenantId: input.tenantId,
    reconciliationId: input.reconciliationId,
    lineId: input.lineId,
    reason,
    userId: input.userId,
    status: 'confirmed',
  });

  await markLineMatched(input.tenantId, input.lineId);
  await refreshBatchCounts(input.tenantId, input.reconciliationId);
  return match;
}

export async function listLinkOptions(tenantId: string, reconciliationId: string) {
  const batch = await getReconciliationBatch(tenantId, reconciliationId);
  if (!batch) throw new Error('Conciliação não encontrada.');

  const [invoices, cashEntries, financeTransactions, reconciled] = await Promise.all([
    listInvoices(tenantId),
    listCashEntries(tenantId),
    listFinanceTransactions(tenantId).catch(() => []),
    listConfirmedTargets(tenantId),
  ]);

  return {
    invoices: invoices
      .filter(
        (invoice) =>
          (invoice.status === 'open' || invoice.status === 'overdue' || invoice.status === 'paid') &&
          !reconciled.invoiceIds.has(invoice.id),
      )
      .map((invoice) => ({
        id: invoice.id,
        associateId: invoice.associateId,
        associateName: invoice.associateName ?? '',
        billingPeriod: invoice.billingPeriod,
        amountCents: invoice.amountCents,
        dueDate: invoice.dueDate,
        status: invoice.status,
        paidAt: invoice.paidAt ?? null,
      })),
    cashEntries: cashEntries
      .filter((entry) => entry.status === 'confirmado' && !reconciled.cashEntryIds.has(entry.id))
      .map((entry) => ({
        id: entry.id,
        descricao: entry.descricao,
        categoria: entry.categoria,
        data: entry.data,
        valor: entry.valor,
        tipo: entry.tipo,
      })),
    financeTransactions: financeTransactions
      .filter(
        (item) =>
          item.status !== 'cancelled' &&
          item.status !== 'reversed' &&
          item.status !== 'draft' &&
          !reconciled.financeTransactionIds.has(item.id),
      )
      .map((item) => ({
        id: item.id,
        code: item.code,
        description: item.description,
        type: item.type,
        totalAmountCents: item.totalAmountCents,
        paidAmountCents: item.paidAmountCents,
        remainingAmountCents: item.remainingAmountCents,
        dueDate: item.dueDate,
        displayStatus: item.displayStatus,
      })),
  };
}

export { listReconciliationBatches };
