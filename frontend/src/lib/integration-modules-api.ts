import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import { API_NOT_CONFIGURED_MESSAGE, getApiBaseUrl, isApiConfiguredForClient } from '@/lib/api-base';

export type PlaceholderIntegrationPublic = {
  moduleId: string;
  enabled: boolean;
  platformEnabled?: boolean;
  configured: boolean;
  notes: string;
  hasApiKey: boolean;
  hasClientId: boolean;
  hasClientSecret: boolean;
  apiKeyMasked: string;
  clientIdMasked: string;
  clientSecretMasked: string;
  updatedAt: string | null;
  updatedBy: string | null;
};

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isApiConfiguredForClient()) throw new Error(API_NOT_CONFIGURED_MESSAGE);
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão expirada.');
  const token = await user.getIdToken();
  const headers = new Headers(init.headers ?? {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${getApiBaseUrl()}${path}`, { ...init, headers, cache: 'no-store' });
}

export async function fetchIntegrationModule(moduleId: string): Promise<PlaceholderIntegrationPublic> {
  const res = await adminFetch(`/api/admin/integrations/modules/${moduleId}`);
  const data = (await res.json().catch(() => ({}))) as Partial<PlaceholderIntegrationPublic> & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Erro ao carregar módulo.');
  return data as PlaceholderIntegrationPublic;
}

export async function saveIntegrationModule(
  moduleId: string,
  patch: {
    enabled?: boolean;
    notes?: string;
    apiKey?: string;
    clientId?: string;
    clientSecret?: string;
  },
): Promise<PlaceholderIntegrationPublic> {
  const res = await adminFetch(`/api/admin/integrations/modules/${moduleId}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { module?: PlaceholderIntegrationPublic; error?: string };
  if (!res.ok) throw new Error(data.error ?? 'Erro ao salvar.');
  return data.module as PlaceholderIntegrationPublic;
}
