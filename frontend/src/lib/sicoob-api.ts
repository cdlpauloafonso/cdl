import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import {
  API_NOT_CONFIGURED_MESSAGE,
  getApiBaseUrl,
  isApiConfiguredForClient,
} from '@/lib/api-base';

const API_BASE = getApiBaseUrl();

export type SicoobIntegrationStatus = {
  configured: boolean;
  environment: 'sandbox' | 'production';
  hasPixKey: boolean;
  hasBoletoAccount: boolean;
};

export type SicoobIntegrationPublic = {
  environment: 'sandbox' | 'production';
  enabled: boolean;
  clientId: string;
  hasClientSecret: boolean;
  hasCertificate: boolean;
  hasPixKey: boolean;
  hasWebhookToken: boolean;
  clientSecretMasked: string;
  pixKeyMasked: string;
  webhookTokenMasked: string;
  numeroCliente: number | null;
  numeroContaCorrente: number | null;
  codigoModalidade: number | null;
  updatedAt: string | null;
  updatedBy: string | null;
  source: 'firestore' | 'env' | 'none';
};

export type SicoobIntegrationUpdate = {
  environment?: 'sandbox' | 'production';
  enabled?: boolean;
  clientId?: string;
  clientSecret?: string;
  /** Conteúdo do arquivo .pfx codificado em base64 — nunca a chave privada em texto puro. */
  certificateBase64?: string;
  certificatePassphrase?: string;
  pixKey?: string;
  webhookToken?: string;
  numeroCliente?: number;
  numeroContaCorrente?: number;
  codigoModalidade?: number;
};

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isApiConfiguredForClient()) {
    throw new Error(API_NOT_CONFIGURED_MESSAGE);
  }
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

export async function fetchSicoobIntegrationStatus(): Promise<SicoobIntegrationStatus | null> {
  if (!isApiConfiguredForClient()) return null;
  try {
    const res = await fetch(`${API_BASE}/api/sicoob/status`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as SicoobIntegrationStatus;
  } catch {
    return null;
  }
}

export async function fetchSicoobIntegration(): Promise<SicoobIntegrationPublic> {
  const res = await adminFetch('/api/sicoob/integration');
  const data = (await res.json().catch(() => ({}))) as Partial<SicoobIntegrationPublic> & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  return data as SicoobIntegrationPublic;
}

export async function saveSicoobIntegration(patch: SicoobIntegrationUpdate): Promise<void> {
  const res = await adminFetch('/api/sicoob/integration', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
}

export async function testSicoobIntegration(): Promise<{
  ok: boolean;
  environment?: string;
  error?: string;
  details?: unknown;
}> {
  try {
    const res = await adminFetch('/api/sicoob/integration/test', { method: 'POST' });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      environment?: string;
      error?: string;
      details?: unknown;
    };
    return { ok: Boolean(data.ok), environment: data.environment, error: data.error, details: data.details };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Falha de rede.' };
  }
}

/** Lê um arquivo .pfx selecionado no navegador e converte para base64 (nunca envia o binário cru). */
export function readCertificateFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string; // data:application/x-pkcs12;base64,AAAA...
      const base64 = result.split(',')[1] ?? '';
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo do certificado.'));
    reader.readAsDataURL(file);
  });
}
