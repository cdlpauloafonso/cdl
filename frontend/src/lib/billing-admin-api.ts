import { getAdminIdToken, waitForFirebaseAuthUser } from '@/lib/admin-auth';
import {
  API_NOT_CONFIGURED_MESSAGE,
  getApiBaseUrl,
  isApiConfiguredForClient,
} from '@/lib/api-base';

const API_BASE = getApiBaseUrl();

export type MembershipInvoiceStatus =
  | 'draft'
  | 'open'
  | 'paid'
  | 'overdue'
  | 'cancelled'
  | 'written_off';

export type MembershipStatus = 'pending' | 'active' | 'paused' | 'cancelled';

export type MembershipInvoice = {
  id: string;
  tenantId: string;
  membershipId: string;
  associateId: string;
  associateName?: string;
  associateCnpj?: string;
  billingPeriod: string;
  amountCents: number;
  dueDate: string;
  status: MembershipInvoiceStatus;
  paidAt?: string | null;
  description?: string;
};

export type Membership = {
  id: string;
  tenantId: string;
  associateId: string;
  planId: string;
  planName?: string;
  status: MembershipStatus;
  startedAt: string;
  endedAt?: string | null;
  nextBillingPeriod?: string;
  amountCents?: number;
};

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isApiConfiguredForClient()) {
    throw new Error(API_NOT_CONFIGURED_MESSAGE);
  }
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão administrativa expirada. Faça login novamente.');
  const idToken = await getAdminIdToken(user);
  const headers = new Headers(init.headers ?? {});
  headers.set('Authorization', `Bearer ${idToken}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, headers, cache: 'no-store' });
  } catch {
    throw new Error(
      `Não foi possível contactar o servidor (${API_BASE}). Verifique se a API está no ar e se NEXT_PUBLIC_API_URL está correta.`,
    );
  }
}

export async function listInvoicesForAdmin(filters?: {
  status?: MembershipInvoiceStatus;
  associateId?: string;
  billingPeriod?: string;
  dueFrom?: string;
  dueTo?: string;
  search?: string;
}): Promise<MembershipInvoice[]> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.associateId) params.set('associateId', filters.associateId);
  if (filters?.billingPeriod) params.set('billingPeriod', filters.billingPeriod);
  if (filters?.dueFrom) params.set('dueFrom', filters.dueFrom);
  if (filters?.dueTo) params.set('dueTo', filters.dueTo);
  if (filters?.search) params.set('search', filters.search);
  const qs = params.toString();
  const res = await adminFetch(`/api/admin/billing/invoices${qs ? `?${qs}` : ''}`);
  const body = (await res.json().catch(() => ({}))) as { invoices?: MembershipInvoice[]; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao listar faturas (${res.status}).`);
  return body.invoices ?? [];
}

export async function verifyInvoicePaymentViaAdminApi(
  invoiceId: string,
): Promise<{ paid: boolean; writtenOff: boolean; message: string }> {
  const res = await adminFetch(`/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/verify-payment`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const body = (await res.json().catch(() => ({}))) as {
    paid?: boolean;
    writtenOff?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao verificar pagamento (${res.status}).`);
  return {
    paid: body.paid === true,
    writtenOff: body.writtenOff === true,
    message: body.message ?? 'Consulta concluída.',
  };
}

export async function cancelInvoiceViaAdminApi(invoiceId: string): Promise<MembershipInvoice> {
  const res = await adminFetch(`/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const body = (await res.json().catch(() => ({}))) as { invoice?: MembershipInvoice; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao cancelar fatura (${res.status}).`);
  if (!body.invoice) throw new Error('Resposta inválida do servidor.');
  return body.invoice;
}

export async function markInvoicePaidViaAdminApi(
  invoiceId: string,
  input?: { paidAt?: string; reason?: string },
): Promise<MembershipInvoice> {
  const res = await adminFetch(`/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/mark-paid`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
  const body = (await res.json().catch(() => ({}))) as { invoice?: MembershipInvoice; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao quitar fatura (${res.status}).`);
  if (!body.invoice) throw new Error('Resposta inválida do servidor.');
  return body.invoice;
}

export async function generateInvoicesViaAdminApi(billingPeriod?: string): Promise<{
  billingPeriod: string;
  created: number;
  skipped: number;
  errors: string[];
}> {
  const res = await adminFetch('/api/admin/billing/jobs/generate-invoices', {
    method: 'POST',
    body: JSON.stringify(billingPeriod ? { billingPeriod } : {}),
  });
  const body = (await res.json().catch(() => ({}))) as {
    billingPeriod?: string;
    created?: number;
    skipped?: number;
    errors?: string[];
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao gerar faturas (${res.status}).`);
  return {
    billingPeriod: body.billingPeriod ?? billingPeriod ?? '',
    created: body.created ?? 0,
    skipped: body.skipped ?? 0,
    errors: body.errors ?? [],
  };
}

export async function listMembershipsForAdmin(associateId?: string): Promise<Membership[]> {
  const qs = associateId ? `?associateId=${encodeURIComponent(associateId)}` : '';
  const res = await adminFetch(`/api/admin/billing/memberships${qs}`);
  const body = (await res.json().catch(() => ({}))) as { memberships?: Membership[]; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao listar mensalidades (${res.status}).`);
  return body.memberships ?? [];
}

export async function createMembershipViaAdminApi(input: {
  associateId: string;
  planId: string;
  startedAt?: string;
  amountCents?: number;
}): Promise<Membership> {
  const res = await adminFetch('/api/admin/billing/memberships', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as { membership?: Membership; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao criar mensalidade (${res.status}).`);
  if (!body.membership) throw new Error('Resposta inválida do servidor.');
  return body.membership;
}

export type AssociateFinanceiro = {
  associado: { id: string; nome?: string; empresa?: string; plano?: string };
  memberships: Membership[];
  invoices: MembershipInvoice[];
};

export async function getAssociateFinanceiro(associateId: string): Promise<AssociateFinanceiro> {
  const res = await adminFetch(`/api/admin/billing/associates/${encodeURIComponent(associateId)}/financeiro`);
  const body = (await res.json().catch(() => ({}))) as AssociateFinanceiro & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao carregar financeiro (${res.status}).`);
  return body;
}

export type ChargeProvider = 'asaas' | 'sicoob';

export type InvoiceChargeResult = {
  provider: ChargeProvider;
  chargeId: string;
  amountCents: number;
  method: 'pix' | 'boleto';
  // Asaas
  paymentId?: string;
  invoiceUrl?: string;
  pix?: { encodedImage: string; payload: string; expirationDate?: string } | null;
  boleto?: { identificationField: string; barCode?: string } | null;
  // Sicoob
  externalId?: string;
  pixCopyPaste?: string;
  boletoLinhaDigitavel?: string;
  boletoCodigoBarras?: string;
  boletoPdfUrl?: string;
};

export async function createInvoiceChargeViaAdminApi(
  invoiceId: string,
  method: 'pix' | 'boleto',
  provider: ChargeProvider = 'sicoob',
): Promise<InvoiceChargeResult> {
  const res = await adminFetch(`/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/charge`, {
    method: 'POST',
    body: JSON.stringify({ method, provider }),
  });
  const body = (await res.json().catch(() => ({}))) as InvoiceChargeResult & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao emitir cobrança (${res.status}).`);
  return body;
}

export type CollectionTimelineEntry = {
  id: string;
  milestoneCode: string;
  channel: string;
  status: string;
  scheduledFor: string;
  sentAt?: string | null;
  skipReason?: string;
};

export async function runCollectionsJobViaAdminApi(runDate?: string): Promise<{
  sent: number;
  skipped: number;
  failed: number;
  processed: number;
  internalAlerts: number;
}> {
  const res = await adminFetch('/api/admin/billing/jobs/run-collections', {
    method: 'POST',
    body: JSON.stringify(runDate ? { runDate } : {}),
  });
  const body = (await res.json().catch(() => ({}))) as {
    sent?: number;
    skipped?: number;
    failed?: number;
    processed?: number;
    internalAlerts?: number;
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao executar régua (${res.status}).`);
  return {
    sent: body.sent ?? 0,
    skipped: body.skipped ?? 0,
    failed: body.failed ?? 0,
    processed: body.processed ?? 0,
    internalAlerts: body.internalAlerts ?? 0,
  };
}

export async function getInvoiceCollectionsTimeline(
  invoiceId: string,
): Promise<CollectionTimelineEntry[]> {
  const res = await adminFetch(
    `/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/collections-timeline`,
  );
  const body = (await res.json().catch(() => ({}))) as {
    timeline?: CollectionTimelineEntry[];
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao carregar régua (${res.status}).`);
  return body.timeline ?? [];
}

export type BoletoNotifyScope = 'overdue' | 'upcoming' | 'both' | 'open';

export type NoticeSendInput = {
  scope: BoletoNotifyScope;
  upcomingDays?: number;
  dueFrom?: string;
  dueTo?: string;
  billingPeriod?: string;
  invoiceIds?: string[];
  associateIds?: string[];
};

export async function getAssociateCobrancasLink(associateId: string): Promise<string> {
  const res = await adminFetch(`/api/admin/billing/associates/${encodeURIComponent(associateId)}/cobrancas-link`);
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !body.url) throw new Error(body.error ?? `Erro ao abrir cobranças (${res.status}).`);
  return body.url;
}

export async function fetchInvoiceBoletoPdf(invoiceId: string): Promise<{ pdf: string; nossoNumero: string }> {
  const res = await adminFetch(`/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/boleto-pdf`);
  const body = (await res.json().catch(() => ({}))) as { pdf?: string; nossoNumero?: string; error?: string };
  if (!res.ok || !body.pdf) throw new Error(body.error ?? `Erro ao abrir o boleto (${res.status}).`);
  return { pdf: body.pdf, nossoNumero: body.nossoNumero ?? 'boleto' };
}

export async function sendInvoiceWhatsAppViaAdminApi(invoiceId: string): Promise<void> {
  const res = await adminFetch(`/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/send-whatsapp`, {
    method: 'POST',
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao enviar WhatsApp (${res.status}).`);
}

export async function sendOverdueEmailsViaAdminApi(
  input: NoticeSendInput,
): Promise<{ sent: number; skipped: number; failed: number; errors: string[] }> {
  const res = await adminFetch('/api/admin/billing/invoices/notify-email', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    sent?: number;
    skipped?: number;
    failed?: number;
    errors?: string[];
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao enviar e-mails (${res.status}).`);
  return {
    sent: body.sent ?? 0,
    skipped: body.skipped ?? 0,
    failed: body.failed ?? 0,
    errors: body.errors ?? [],
  };
}

export async function enqueueInvoiceWhatsAppViaAdminApi(
  input: NoticeSendInput,
): Promise<{ broadcastId: string; queued: number; skipped: number }> {
  const res = await adminFetch('/api/admin/billing/invoices/notify-whatsapp', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as {
    broadcastId?: string;
    queued?: number;
    skipped?: number;
    error?: string;
  };
  if (!res.ok || !body.broadcastId) throw new Error(body.error ?? `Erro ao criar a fila (${res.status}).`);
  return { broadcastId: body.broadcastId, queued: body.queued ?? 0, skipped: body.skipped ?? 0 };
}

export type PreviewBucket = 'not_invoiced' | 'open' | 'overdue' | 'paid' | 'other';

export type BillingPreviewResult = {
  billingPeriod: string;
  counts: Record<PreviewBucket, number>;
  totalsCents: Record<PreviewBucket, number>;
  rows: Array<{
    membershipId: string;
    associateId: string;
    associateName?: string;
    amountCents: number;
    bucket: PreviewBucket;
    invoiceId?: string;
    invoiceStatus?: string;
  }>;
};

export async function fetchBillingPreview(billingPeriod?: string): Promise<BillingPreviewResult> {
  const params = new URLSearchParams();
  if (billingPeriod?.trim()) params.set('billingPeriod', billingPeriod.trim());
  const qs = params.toString();
  const res = await adminFetch(`/api/admin/billing/preview${qs ? `?${qs}` : ''}`);
  const body = (await res.json().catch(() => ({}))) as {
    preview?: BillingPreviewResult;
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? `Erro ao carregar prévia (${res.status}).`);
  if (!body.preview) throw new Error('Resposta inválida do servidor (prévia).');
  return body.preview;
}

export type AgingRow = {
  associateId: string;
  associateName: string;
  associateCnpj?: string;
  invoiceCount: number;
  totalCents: number;
  oldestDueDate: string;
  maxDaysOverdue: number;
};

export type AgingResult = {
  asOf: string;
  rows: AgingRow[];
  totalCents: number;
  associateCount: number;
};

export async function fetchBillingAging(
  asOf?: string,
  filters?: { dueFrom?: string; dueTo?: string; scope?: BoletoNotifyScope; billingPeriod?: string; search?: string },
): Promise<AgingResult> {
  const params = new URLSearchParams();
  if (asOf?.trim()) params.set('asOf', asOf.trim());
  if (filters?.dueFrom) params.set('dueFrom', filters.dueFrom);
  if (filters?.dueTo) params.set('dueTo', filters.dueTo);
  if (filters?.scope) params.set('scope', filters.scope);
  if (filters?.billingPeriod) params.set('billingPeriod', filters.billingPeriod);
  if (filters?.search) params.set('search', filters.search);
  const qs = params.toString();
  const res = await adminFetch(`/api/admin/billing/aging${qs ? `?${qs}` : ''}`);
  const body = (await res.json().catch(() => ({}))) as { aging?: AgingResult; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Erro ao carregar inadimplência (${res.status}).`);
  if (!body.aging) throw new Error('Resposta inválida do servidor (aging).');
  return body.aging;
}

/** @deprecated Importe de `@/lib/finance-admin-api` */
export {
  assignManualReconciliationMatch,
  confirmReconciliationMatchApi,
  getReconciliationDetail,
  importReconciliationFile,
  listReconciliationBatches,
  rejectReconciliationMatchApi,
  rerunReconciliationSuggestions,
  type ReconciliationBatch,
  type ReconciliationLine,
  type ReconciliationMatch,
} from '@/lib/finance-admin-api';
