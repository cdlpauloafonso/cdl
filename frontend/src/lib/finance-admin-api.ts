import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import {
  API_NOT_CONFIGURED_MESSAGE,
  getApiBaseUrl,
  isApiConfiguredForClient,
} from '@/lib/api-base';

const API_BASE = getApiBaseUrl();
const FINANCE_PREFIX = '/api/admin/finance';

async function financeFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isApiConfiguredForClient()) {
    throw new Error(API_NOT_CONFIGURED_MESSAGE);
  }
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão administrativa expirada. Faça login novamente.');
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  try {
    return await fetch(`${API_BASE}${FINANCE_PREFIX}${path}`, { ...init, headers, cache: 'no-store' });
  } catch {
    throw new Error(
      `Não foi possível contactar o servidor (${API_BASE}). Verifique se a API está no ar e se NEXT_PUBLIC_API_URL está correta.`,
    );
  }
}

export type ReconciliationBatch = {
  id: string;
  tenantId: string;
  source: 'ofx' | 'csv' | 'cnab' | 'api' | 'manual';
  bankCode?: string;
  fileName?: string;
  status: string;
  lineCount: number;
  matchedCount: number;
  confirmedCount: number;
  importedBy: string;
  importedAt: string;
};

export type ReconciliationLine = {
  id: string;
  reconciliationId: string;
  transactionDate: string;
  amountCents: number;
  description: string;
  bankReference?: string;
  externalReference?: string;
  direction?: 'credit' | 'debit';
  matched: boolean;
  ignoreReason?: string;
};

export type ReconciliationInvoiceSummary = {
  id: string;
  associateId?: string;
  associateName: string;
  billingPeriod: string;
  amountCents: number;
  dueDate: string;
  status: string;
  paidAt?: string | null;
};

export type ReconciliationCashSummary = {
  id: string;
  descricao: string;
  categoria: string;
  data: string;
  valor: number;
  tipo: 'entrada' | 'saida';
};

export type ReconciliationMatch = {
  id: string;
  reconciliationId: string;
  lineId: string;
  membershipInvoiceId?: string;
  membershipInvoiceIds?: string[];
  cashEntryId?: string;
  confidence: 'high' | 'medium' | 'low' | 'manual';
  matchedBy: 'auto' | 'user';
  status: 'suggested' | 'confirmed' | 'rejected';
  confirmedAt?: string;
  invoice?: ReconciliationInvoiceSummary | null;
  invoices?: ReconciliationInvoiceSummary[];
  cashEntry?: ReconciliationCashSummary | null;
  reason?: string;
};

export async function listReconciliationBatches(): Promise<ReconciliationBatch[]> {
  const res = await financeFetch('/reconciliations');
  const body = (await res.json().catch(() => ({}))) as {
    batches?: ReconciliationBatch[];
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao listar conciliações (${res.status}).`);
  return body.batches ?? [];
}

export async function importSicoobStatement(input: {
  mes?: number;
  ano?: number;
  dataInicio?: string;
  dataFim?: string;
}): Promise<{ batch: ReconciliationBatch; suggestionCount: number; reused: boolean; addedCount: number }> {
  const res = await financeFetch('/reconciliations/import-sicoob', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    batch?: ReconciliationBatch;
    suggestionCount?: number;
    reused?: boolean;
    addedCount?: number;
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao buscar extrato Sicoob (${res.status}).`);
  if (!body.batch) throw new Error('Resposta inválida do servidor.');
  return {
    batch: body.batch,
    suggestionCount: body.suggestionCount ?? 0,
    reused: body.reused === true,
    addedCount: body.addedCount ?? body.batch.lineCount,
  };
}

export async function importReconciliationFile(input: {
  source: 'ofx' | 'csv';
  fileName: string;
  contentBase64: string;
  bankCode?: string;
}): Promise<{ batch: ReconciliationBatch; suggestionCount: number }> {
  const res = await financeFetch('/reconciliations/import', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    batch?: ReconciliationBatch;
    suggestionCount?: number;
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao importar (${res.status}).`);
  if (!body.batch) throw new Error('Resposta inválida do servidor.');
  return { batch: body.batch, suggestionCount: body.suggestionCount ?? 0 };
}

export async function getReconciliationDetail(reconciliationId: string): Promise<{
  batch: ReconciliationBatch;
  lines: ReconciliationLine[];
  matches: ReconciliationMatch[];
}> {
  const res = await financeFetch(`/reconciliations/${encodeURIComponent(reconciliationId)}`);
  const body = (await res.json().catch(() => ({}))) as {
    batch?: ReconciliationBatch;
    lines?: ReconciliationLine[];
    matches?: ReconciliationMatch[];
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao carregar (${res.status}).`);
  if (!body.batch) throw new Error('Conciliação não encontrada.');
  return {
    batch: body.batch,
    lines: body.lines ?? [],
    matches: body.matches ?? [],
  };
}

export async function confirmReconciliationMatchApi(
  reconciliationId: string,
  matchId: string,
  reason?: string,
): Promise<void> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/matches/${encodeURIComponent(matchId)}/confirm`,
    { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) },
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao confirmar (${res.status}).`);
}

export async function rejectReconciliationMatchApi(
  reconciliationId: string,
  matchId: string,
  reason?: string,
): Promise<void> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/matches/${encodeURIComponent(matchId)}/reject`,
    { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) },
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao rejeitar (${res.status}).`);
}

export async function assignManualReconciliationMatch(
  reconciliationId: string,
  lineId: string,
  target: { membershipInvoiceId?: string; membershipInvoiceIds?: string[]; cashEntryId?: string },
): Promise<void> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/lines/${encodeURIComponent(lineId)}/match`,
    { method: 'POST', body: JSON.stringify(target) },
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao vincular (${res.status}).`);
}

export async function getReconciliationLinkOptions(reconciliationId: string): Promise<{
  invoices: ReconciliationInvoiceSummary[];
  cashEntries: ReconciliationCashSummary[];
}> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/link-options`,
  );
  const body = (await res.json().catch(() => ({}))) as {
    invoices?: ReconciliationInvoiceSummary[];
    cashEntries?: ReconciliationCashSummary[];
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao carregar vínculos (${res.status}).`);
  return { invoices: body.invoices ?? [], cashEntries: body.cashEntries ?? [] };
}

export async function undoReconciliationLine(reconciliationId: string, lineId: string): Promise<void> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/lines/${encodeURIComponent(lineId)}/undo`,
    { method: 'POST', body: '{}' },
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao desfazer a conferência (${res.status}).`);
}

export async function ignoreReconciliationLine(
  reconciliationId: string,
  lineId: string,
  reason: string,
): Promise<void> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/lines/${encodeURIComponent(lineId)}/ignore`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao conferir a linha (${res.status}).`);
}

export async function registerReconciliationCashEntry(
  reconciliationId: string,
  lineId: string,
  input: { categoria: string; descricao: string; metodoPagamento: 'pix' | 'cartao' | 'dinheiro' },
): Promise<void> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/lines/${encodeURIComponent(lineId)}/cash-entry`,
    { method: 'POST', body: JSON.stringify(input) },
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao registrar lançamento (${res.status}).`);
}

export type CashCategoryOption = {
  id: string;
  nome: string;
  descricao?: string;
  created_at?: string | null;
};

export type CashEntry = {
  id: string;
  data: string;
  descricao: string;
  categoria: string;
  tipo: 'entrada' | 'saida';
  valor: number;
  metodo_pagamento: 'pix' | 'cartao' | 'dinheiro';
  status: 'confirmado' | 'pendente';
};

async function readFinanceJson<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${fallback} (${res.status}).`);
  return body;
}

export async function listCashCategoriesViaAdminApi(): Promise<CashCategoryOption[]> {
  const res = await financeFetch('/cash/categories');
  const body = await readFinanceJson<{ categories?: CashCategoryOption[] }>(res, 'Erro ao listar categorias');
  return body.categories ?? [];
}

export async function createCashCategoryViaAdminApi(input: {
  nome: string;
  descricao?: string;
}): Promise<CashCategoryOption> {
  const res = await financeFetch('/cash/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = await readFinanceJson<{ category?: CashCategoryOption }>(res, 'Erro ao criar categoria');
  if (!body.category) throw new Error('Categoria não retornada pelo servidor.');
  return body.category;
}

export async function updateCashCategoryViaAdminApi(
  categoryId: string,
  input: { nome: string; descricao?: string },
): Promise<void> {
  const res = await financeFetch(`/cash/categories/${encodeURIComponent(categoryId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  await readFinanceJson(res, 'Erro ao atualizar categoria');
}

export async function deleteCashCategoryViaAdminApi(categoryId: string): Promise<void> {
  const res = await financeFetch(`/cash/categories/${encodeURIComponent(categoryId)}`, {
    method: 'DELETE',
  });
  await readFinanceJson(res, 'Erro ao excluir categoria');
}

export async function listCashEntriesViaAdminApi(): Promise<CashEntry[]> {
  const res = await financeFetch('/cash/entries');
  const body = await readFinanceJson<{ entries?: CashEntry[] }>(res, 'Erro ao listar lançamentos');
  return body.entries ?? [];
}

export async function createCashEntryViaAdminApi(
  input: Omit<CashEntry, 'id'>,
): Promise<CashEntry> {
  const res = await financeFetch('/cash/entries', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = await readFinanceJson<{ entry?: CashEntry }>(res, 'Erro ao criar lançamento');
  if (!body.entry) throw new Error('Lançamento não retornado pelo servidor.');
  return body.entry;
}

export async function updateCashEntryViaAdminApi(
  entryId: string,
  input: Omit<CashEntry, 'id'>,
): Promise<void> {
  const res = await financeFetch(`/cash/entries/${encodeURIComponent(entryId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  await readFinanceJson(res, 'Erro ao atualizar lançamento');
}

export async function deleteCashEntryViaAdminApi(entryId: string): Promise<void> {
  const res = await financeFetch(`/cash/entries/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
  });
  await readFinanceJson(res, 'Erro ao excluir lançamento');
}

export async function rerunReconciliationSuggestions(reconciliationId: string): Promise<number> {
  const res = await financeFetch(
    `/reconciliations/${encodeURIComponent(reconciliationId)}/suggest-matches`,
    { method: 'POST', body: '{}' },
  );
  const body = (await res.json().catch(() => ({}))) as { suggestionCount?: number; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao sugerir (${res.status}).`);
  return body.suggestionCount ?? 0;
}

export type CashSummary = {
  entradasCents: number;
  saidasCents: number;
  saldoCents: number;
  pendentes: number;
};

export async function getCashSummaryViaAdminApi(): Promise<CashSummary> {
  const res = await financeFetch('/cash/summary');
  const body = (await res.json().catch(() => ({}))) as {
    summary?: CashSummary;
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao carregar caixa (${res.status}).`);
  return (
    body.summary ?? { entradasCents: 0, saidasCents: 0, saldoCents: 0, pendentes: 0 }
  );
}
