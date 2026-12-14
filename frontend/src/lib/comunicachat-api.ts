import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import {
  API_NOT_CONFIGURED_MESSAGE,
  getApiBaseUrl,
  isApiConfiguredForClient,
} from '@/lib/api-base';

const API_BASE = getApiBaseUrl();

function assertApiReachable(): void {
  if (!isApiConfiguredForClient()) {
    throw new Error(API_NOT_CONFIGURED_MESSAGE);
  }
}

export type ComunicaChatIntegrationStatus = {
  enabled: boolean;
  providerReady: boolean;
  channelId: string;
  source: 'firestore' | 'env' | 'none';
};

export type ComunicaChatIntegrationPublic = {
  enabled: boolean;
  platformEnabled?: boolean;
  providerReady?: boolean;
  hasClientToken: boolean;
  clientTokenMasked: string;
  channelId: string;
  updatedAt: string | null;
  updatedBy: string | null;
  source: 'firestore' | 'env' | 'none';
};

export type ComunicaChatIntegrationUpdate = {
  enabled?: boolean;
  clientToken?: string;
  channelId?: string;
  clearClientToken?: boolean;
};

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

function apiErrorMessage(status: number, serverError?: string): string {
  if (serverError) return serverError;
  if (status === 404) {
    return 'Rotas ComunicaChat não encontradas no servidor. Atualize o backend (deploy) e reinicie o PM2.';
  }
  return `Erro ${status}`;
}

export async function fetchComunicaChatIntegrationStatus(): Promise<ComunicaChatIntegrationStatus | null> {
  if (!isApiConfiguredForClient()) return null;
  try {
    const res = await fetch(`${API_BASE}/api/comunicachat/status`, { cache: 'no-store' });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    return (await res.json()) as ComunicaChatIntegrationStatus;
  } catch {
    return null;
  }
}

export async function fetchComunicaChatIntegration(): Promise<ComunicaChatIntegrationPublic> {
  const res = await adminFetch('/api/comunicachat/integration');
  const data = (await res.json().catch(() => ({}))) as Partial<ComunicaChatIntegrationPublic> & {
    error?: string;
  };
  if (!res.ok) throw new Error(apiErrorMessage(res.status, data.error));
  return data as ComunicaChatIntegrationPublic;
}

export async function saveComunicaChatIntegration(
  patch: ComunicaChatIntegrationUpdate,
): Promise<ComunicaChatIntegrationPublic> {
  const res = await adminFetch('/api/comunicachat/integration', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ComunicaChatIntegrationPublic> & {
    error?: string;
  };
  if (!res.ok) throw new Error(apiErrorMessage(res.status, data.error));
  return data as ComunicaChatIntegrationPublic;
}

export async function testComunicaChatIntegration(): Promise<{
  ok: boolean;
  channelId?: string;
  accountName?: string | null;
  accountId?: number | null;
  error?: string;
}> {
  try {
    const res = await adminFetch('/api/comunicachat/integration/test', { method: 'POST' });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      channelId?: string;
      accountName?: string | null;
      accountId?: number | null;
      error?: string;
    };
    return {
      ok: Boolean(data.ok),
      channelId: data.channelId,
      accountName: data.accountName,
      accountId: data.accountId,
      error: data.error,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Falha de rede.' };
  }
}
