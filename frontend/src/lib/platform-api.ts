import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import { API_NOT_CONFIGURED_MESSAGE, getApiBaseUrl, isApiConfiguredForClient } from '@/lib/api-base';

export type PlatformTenant = {
  id: string;
  name: string;
  status: 'active' | 'disabled';
};

export type PlatformIntegrationModuleMeta = {
  id: string;
  label: string;
  category: string;
  group?: string;
  description: string;
  implemented: boolean;
};

export type TenantModuleLicense = {
  tenantId: string;
  moduleId: string;
  enabled: boolean;
  notes: string;
  explicit: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
};

async function platformFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isApiConfiguredForClient()) throw new Error(API_NOT_CONFIGURED_MESSAGE);
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão expirada.');
  const token = await user.getIdToken();
  const headers = new Headers(init.headers ?? {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${getApiBaseUrl()}${path}`, { ...init, headers, cache: 'no-store' });
}

export async function fetchPlatformTenants(): Promise<PlatformTenant[]> {
  const res = await platformFetch('/api/platform/tenants');
  const data = (await res.json().catch(() => ({}))) as { tenants?: PlatformTenant[]; error?: string };
  if (!res.ok) throw new Error(data.error ?? 'Erro ao listar instituições.');
  return data.tenants ?? [];
}

export async function fetchPlatformIntegrationModules(): Promise<PlatformIntegrationModuleMeta[]> {
  const res = await platformFetch('/api/platform/integration-modules');
  const data = (await res.json().catch(() => ({}))) as {
    modules?: PlatformIntegrationModuleMeta[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Erro ao carregar catálogo.');
  return data.modules ?? [];
}

export async function fetchTenantModuleLicenses(tenantId: string): Promise<TenantModuleLicense[]> {
  const res = await platformFetch(`/api/platform/tenants/${encodeURIComponent(tenantId)}/modules`);
  const data = (await res.json().catch(() => ({}))) as {
    licenses?: TenantModuleLicense[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Erro ao carregar módulos.');
  return data.licenses ?? [];
}

export async function saveTenantModuleLicense(
  tenantId: string,
  moduleId: string,
  patch: { enabled: boolean; notes?: string },
): Promise<TenantModuleLicense> {
  const res = await platformFetch(
    `/api/platform/tenants/${encodeURIComponent(tenantId)}/modules/${encodeURIComponent(moduleId)}`,
    { method: 'PUT', body: JSON.stringify(patch) },
  );
  const data = (await res.json().catch(() => ({}))) as { license?: TenantModuleLicense; error?: string };
  if (!res.ok) throw new Error(data.error ?? 'Erro ao salvar licença.');
  return data.license as TenantModuleLicense;
}
