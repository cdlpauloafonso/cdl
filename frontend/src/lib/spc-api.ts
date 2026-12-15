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