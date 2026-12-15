import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import {
  API_NOT_CONFIGURED_MESSAGE,
  getApiBaseUrl,
  isApiConfiguredForClient,
} from '@/lib/api-base';

const API_BASE = getApiBaseUrl();
const SPC_ADMIN_PREFIX = '/api/admin/spc';

function assertApiReachable(): void {
  if (!isApiConfiguredForClient()) {
    throw new Error(API_NOT_CONFIGURED_MESSAGE);
  }
}

export type SpcEnvironment = 'homolog' | 'prod';

export type SpcIntegrationPublic = {
  environment: SpcEnvironment;
  enabled: boolean;
  username: string;
  hasPassword: boolean;
  passwordMasked: string;
  stationCode: string | null;
  operatorCode: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  source: 'firestore' | 'env' | 'none';
};

export type SpcIntegrationUpdate = {
  environment?: SpcEnvironment;
  enabled?: boolean;
  username?: string;
  password?: string;
  stationCode?: string;
  operatorCode?: string;
  clearPassword?: boolean;
};

export type SpcConsumerType = 'F' | 'J';

export type SpcBalconyOptionalInsumo = {
  codigo: number;
  nome: string;
  salePriceCents: number;
  costCents: number;
};

export type SpcBalconyProduct = {
  id: string;
  tenantId: string;
  productCode: string;
  name: string;
  consumerTypes: SpcConsumerType[];
  salePriceCents: number;
  costCents: number;
  optionalInsumos: SpcBalconyOptionalInsumo[];
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

export type SpcBalconyProductCreate = {
  productCode: string;
  name: string;
  consumerTypes: SpcConsumerType[];
  salePriceCents: number;
  costCents: number;
  optionalInsumos?: SpcBalconyOptionalInsumo[];
  active?: boolean;
};

export type SpcBalconyProductPatch = Partial<SpcBalconyProductCreate>;

export type SpcConfigTestInput = {
  productCode: string;
  document: string;
  tipoConsumidor?: SpcConsumerType;
  codigoInsumoOpcional?: number[];
};

export class SpcApiError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus: number) {
    super(message);
    this.name = 'SpcApiError';
    this.httpStatus = httpStatus;
  }
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  assertApiReachable();
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão administrativa expirada. Faça login novamente.');
  const idToken = await user.getIdToken();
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

async function parseJsonError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return typeof data.error === 'string' && data.error ? data.error : fallback;
}

/** Exibe centavos como moeda BRL (somente leitura). */
export function formatCentsAsBrl(cents: number): string {
  const value = Number.isFinite(cents) ? cents / 100 : 0;
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Converte texto digitado (pt-BR) em centavos inteiros. */
export function parseBrlInputToCents(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const normalized = t.replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number.parseFloat(normalized);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export async function fetchSpcIntegration(): Promise<SpcIntegrationPublic> {
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/config`);
  const data = (await res.json().catch(() => ({}))) as Partial<SpcIntegrationPublic> & {
    error?: string;
  };
  if (res.status === 403) {
    throw new SpcApiError(data.error ?? 'Módulo SPC não liberado.', 403);
  }
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  return data as SpcIntegrationPublic;
}

export async function saveSpcIntegration(patch: SpcIntegrationUpdate): Promise<SpcIntegrationPublic> {
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/config`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<SpcIntegrationPublic> & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  return data as SpcIntegrationPublic;
}

export async function testSpcIntegration(input: SpcConfigTestInput): Promise<{
  ok: boolean;
  environment?: SpcEnvironment;
  warning?: string;
  error?: string;
  details?: string;
}> {
  try {
    const res = await adminFetch(`${SPC_ADMIN_PREFIX}/config/test`, {
      method: 'POST',
      body: JSON.stringify({
        productCode: input.productCode.trim(),
        document: input.document.trim(),
        ...(input.tipoConsumidor ? { tipoConsumidor: input.tipoConsumidor } : {}),
        ...(input.codigoInsumoOpcional?.length
          ? { codigoInsumoOpcional: input.codigoInsumoOpcional }
          : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      environment?: SpcEnvironment;
      warning?: string;
      error?: string;
      details?: string;
    };
    return {
      ok: Boolean(data.ok),
      environment: data.environment,
      warning: data.warning,
      error: data.error,
      details: data.details,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Falha de rede.' };
  }
}

export async function listSpcBalconyProducts(options?: {
  activeOnly?: boolean;
}): Promise<SpcBalconyProduct[]> {
  const qs = options?.activeOnly ? '?active=true' : '';
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/balcony-products${qs}`);
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `Erro ${res.status}`));
  }
  const data = (await res.json()) as { products?: SpcBalconyProduct[] };
  return Array.isArray(data.products) ? data.products : [];
}

export async function createSpcBalconyProduct(
  payload: SpcBalconyProductCreate,
): Promise<SpcBalconyProduct> {
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/balcony-products`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { product?: SpcBalconyProduct; error?: string };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  if (!data.product) throw new Error('Resposta inválida ao criar produto.');
  return data.product;
}

export async function updateSpcBalconyProduct(
  id: string,
  patch: SpcBalconyProductPatch,
): Promise<SpcBalconyProduct> {
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/balcony-products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { product?: SpcBalconyProduct; error?: string };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  if (!data.product) throw new Error('Resposta inválida ao atualizar produto.');
  return data.product;
}

export type SpcPaymentStatus = 'pendente' | 'pago' | 'cortesia' | 'cancelada';
export type SpcPaymentMethod = 'pix' | 'dinheiro' | 'cartao_maquina';

export type SpcSelectedInsumoSnapshot = {
  codigo: string;
  nome: string;
  salePriceCents: number;
  costCents: number;
};

export type SpcConsultationSummary = {
  id: string;
  tenantId: string;
  origin: 'balcao' | 'portal_associado';
  billingMode: 'avulsa' | 'faturada';
  productCode: string;
  productNameSnapshot: string;
  selectedInsumos: SpcSelectedInsumoSnapshot[];
  consumerType: SpcConsumerType;
  document: string;
  consumerName: string | null;
  protocol: string;
  protocolFormatted: string;
  paymentStatus: SpcPaymentStatus;
  salePriceCents: number;
  receivedCents: number;
  paymentMethod: SpcPaymentMethod | null;
  spcCostCents: number;
  spcCalledAt: string;
  spcSuccess: boolean;
  operatorUserId: string;
  cashEntryId: string | null;
  pixExternalId: string | null;
  pixIdempotencyKey: string | null;
  settlementStatus: 'na' | 'pending_manual' | 'settled';
  createdAt: string;
  updatedAt: string;
};

export type SpcConsultationExecuteInput = {
  productId: string;
  consumerType: SpcConsumerType;
  document: string;
  selectedInsumoCodigos?: number[];
};

export type SpcConsultationExecuteResult = {
  consultation: SpcConsultationSummary;
  result: unknown;
};

export type SpcPixChargePublic = {
  provider: 'asaas' | 'sicoob';
  externalId: string;
  amountCents: number;
  copyPaste: string;
  encodedImage?: string;
  expirationDate?: string;
  idempotencyKey: string;
};

export type SpcConsultationsListFilters = {
  paymentStatus?: SpcPaymentStatus;
  operatorUserId?: string;
  productCode?: string;
  createdFrom?: string;
  createdTo?: string;
  take?: number;
};

export type SpcConsultationsReportFilters = {
  from: string;
  to: string;
  paymentStatus?: SpcPaymentStatus;
  paymentMethod?: SpcPaymentMethod;
  operatorUserId?: string;
  productCode?: string;
};

export type SpcConsultationsStatusTotals = {
  count: number;
  receivedCentsSum: number;
  spcCostCentsSum: number;
};

export type SpcConsultationsReportTotals = {
  count: number;
  receivedCentsSum: number;
  spcCostCentsSum: number;
  byStatus: Record<SpcPaymentStatus, SpcConsultationsStatusTotals>;
};

export type PaySpcConsultationInput = {
  method: SpcPaymentMethod;
  receivedCents: number;
};

function buildQueryString(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    qs.set(key, String(value));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export async function executeSpcConsultation(
  input: SpcConsultationExecuteInput,
): Promise<SpcConsultationExecuteResult> {
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/consultations`, {
    method: 'POST',
    body: JSON.stringify({
      productId: input.productId,
      consumerType: input.consumerType,
      document: input.document.trim(),
      selectedInsumoCodigos: input.selectedInsumoCodigos ?? [],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as SpcConsultationExecuteResult & {
    error?: string;
    code?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  if (!data.consultation) throw new Error('Resposta inválida ao executar consulta.');
  return data;
}

export async function listSpcConsultations(
  filters: SpcConsultationsListFilters = {},
): Promise<SpcConsultationSummary[]> {
  const qs = buildQueryString({
    paymentStatus: filters.paymentStatus,
    operatorUserId: filters.operatorUserId,
    productCode: filters.productCode,
    createdFrom: filters.createdFrom,
    createdTo: filters.createdTo,
    take: filters.take,
  });
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/consultations${qs}`);
  if (!res.ok) throw new Error(await parseJsonError(res, `Erro ${res.status}`));
  const data = (await res.json()) as { consultations?: SpcConsultationSummary[] };
  return Array.isArray(data.consultations) ? data.consultations : [];
}

export async function fetchSpcConsultationsReport(
  filters: SpcConsultationsReportFilters,
): Promise<{ items: SpcConsultationSummary[]; totals: SpcConsultationsReportTotals }> {
  const qs = buildQueryString({
    from: filters.from,
    to: filters.to,
    paymentStatus: filters.paymentStatus,
    paymentMethod: filters.paymentMethod,
    operatorUserId: filters.operatorUserId,
    productCode: filters.productCode,
  });
  const res = await adminFetch(`${SPC_ADMIN_PREFIX}/reports/consultations${qs}`);
  if (!res.ok) throw new Error(await parseJsonError(res, `Erro ${res.status}`));
  const data = (await res.json()) as {
    items?: SpcConsultationSummary[];
    totals?: SpcConsultationsReportTotals;
  };
  if (!data.totals) throw new Error('Relatório inválido.');
  return {
    items: Array.isArray(data.items) ? data.items : [],
    totals: data.totals,
  };
}

export async function createSpcConsultationPix(
  consultationId: string,
): Promise<SpcPixChargePublic> {
  const res = await adminFetch(
    `${SPC_ADMIN_PREFIX}/consultations/${encodeURIComponent(consultationId)}/pix`,
    { method: 'POST' },
  );
  const data = (await res.json().catch(() => ({}))) as { pix?: SpcPixChargePublic; error?: string };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  if (!data.pix) throw new Error('Resposta PIX inválida.');
  return data.pix;
}

export async function paySpcConsultation(
  consultationId: string,
  body: PaySpcConsultationInput,
): Promise<SpcConsultationSummary> {
  const res = await adminFetch(
    `${SPC_ADMIN_PREFIX}/consultations/${encodeURIComponent(consultationId)}/pay`,
    { method: 'POST', body: JSON.stringify(body) },
  );
  const data = (await res.json().catch(() => ({}))) as {
    consultation?: SpcConsultationSummary;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  if (!data.consultation) throw new Error('Resposta inválida ao registrar pagamento.');
  return data.consultation;
}

export async function courtesySpcConsultation(
  consultationId: string,
): Promise<SpcConsultationSummary> {
  const res = await adminFetch(
    `${SPC_ADMIN_PREFIX}/consultations/${encodeURIComponent(consultationId)}/courtesy`,
    { method: 'POST' },
  );
  const data = (await res.json().catch(() => ({}))) as {
    consultation?: SpcConsultationSummary;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  if (!data.consultation) throw new Error('Resposta inválida ao registrar cortesia.');
  return data.consultation;
}

export async function cancelSpcConsultation(
  consultationId: string,
): Promise<SpcConsultationSummary> {
  const res = await adminFetch(
    `${SPC_ADMIN_PREFIX}/consultations/${encodeURIComponent(consultationId)}/cancel`,
    { method: 'POST' },
  );
  const data = (await res.json().catch(() => ({}))) as {
    consultation?: SpcConsultationSummary;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  if (!data.consultation) throw new Error('Resposta inválida ao cancelar.');
  return data.consultation;
}

/** Máscara CPF/CNPJ para exibição em listas (LGPD). */
export function maskSpcDocument(digits: string, consumerType: SpcConsumerType): string {
  const d = digits.replace(/\D/g, '');
  if (consumerType === 'F' && d.length === 11) {
    return `***.***.***-${d.slice(-2)}`;
  }
  if (consumerType === 'J' && d.length === 14) {
    return `**.***.***/****-${d.slice(-2)}`;
  }
  return '—';
}