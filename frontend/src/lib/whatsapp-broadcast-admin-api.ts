import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import { API_NOT_CONFIGURED_MESSAGE, getApiBaseUrl, isApiConfiguredForClient } from '@/lib/api-base';

const API_BASE = getApiBaseUrl();

export type BroadcastStatus = 'draft' | 'sending' | 'paused' | 'completed' | 'cancelled';

export type BroadcastMessageBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; caption?: string }
  | { type: 'video'; url: string; caption?: string }
  | { type: 'audio'; url: string }
  | { type: 'document'; url: string; fileName: string };

export type WhatsAppBroadcast = {
  id: string;
  tenantId: string;
  name: string;
  status: BroadcastStatus;
  messageBlocks: BroadcastMessageBlock[];
  variableTokens: string[];
  delayMinSec: number;
  delayMaxSec: number;
  audienceSource: 'associados' | 'csv';
  audienceFilter?: { status?: string };
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  createdBy: string;
};

export type BroadcastRecipient = {
  id: string;
  broadcastId: string;
  contactId: string;
  displayName: string;
  variables: Record<string, string>;
  status: 'pending' | 'sent' | 'failed';
  sentAt?: string | null;
  error?: string | null;
};

function assertApiReachable(): void {
  if (!isApiConfiguredForClient()) throw new Error(API_NOT_CONFIGURED_MESSAGE);
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  assertApiReachable();
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão administrativa expirada. Faça login novamente.');
  const idToken = await user.getIdToken();
  const headers = new Headers(init.headers ?? {});
  headers.set('Authorization', `Bearer ${idToken}`);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, headers, cache: 'no-store' });
  } catch {
    throw new Error(`Não foi possível contactar o servidor (${API_BASE}).`);
  }
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  return data;
}

export async function listBroadcasts(): Promise<WhatsAppBroadcast[]> {
  const res = await adminFetch('/api/whatsapp-broadcasts');
  const data = await parseJsonOrThrow<{ broadcasts: WhatsAppBroadcast[] }>(res);
  return data.broadcasts;
}

export async function getBroadcast(id: string): Promise<WhatsAppBroadcast> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}`);
  const data = await parseJsonOrThrow<{ broadcast: WhatsAppBroadcast }>(res);
  return data.broadcast;
}

export async function createBroadcast(input: {
  name: string;
  messageBlocks: BroadcastMessageBlock[];
  delayMinSec: number;
  delayMaxSec: number;
}): Promise<WhatsAppBroadcast> {
  const res = await adminFetch('/api/whatsapp-broadcasts', { method: 'POST', body: JSON.stringify(input) });
  const data = await parseJsonOrThrow<{ broadcast: WhatsAppBroadcast }>(res);
  return data.broadcast;
}

export async function updateBroadcast(
  id: string,
  patch: Partial<Pick<WhatsAppBroadcast, 'name' | 'messageBlocks' | 'delayMinSec' | 'delayMaxSec'>>,
): Promise<WhatsAppBroadcast> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  const data = await parseJsonOrThrow<{ broadcast: WhatsAppBroadcast }>(res);
  return data.broadcast;
}

export async function deleteBroadcast(id: string): Promise<void> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `Erro ${res.status}`);
  }
}

export async function setAudienceFromAssociados(
  id: string,
  filter?: { status?: string; associateIds?: string[] },
): Promise<{ totalRecipients: number; skippedCount: number }> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}/audience/associados`, {
    method: 'POST',
    body: JSON.stringify(filter ?? {}),
  });
  return parseJsonOrThrow(res);
}

export async function setAudienceFromCsv(
  id: string,
  file: File,
  mapping: { telefone: string; nome?: string; variables: Record<string, string> },
): Promise<{ totalRecipients: number; skippedCount: number }> {
  assertApiReachable();
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão administrativa expirada. Faça login novamente.');
  const idToken = await user.getIdToken();

  const formData = new FormData();
  formData.append('file', file);
  formData.append('mapping', JSON.stringify(mapping));

  const res = await fetch(`${API_BASE}/api/whatsapp-broadcasts/${id}/audience/csv`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
    body: formData,
    cache: 'no-store',
  });
  return parseJsonOrThrow(res);
}

/** Upload temporário de vídeo/áudio/documento (apagado quando a campanha termina). */
export async function uploadBroadcastMedia(id: string, file: File): Promise<{ url: string; fileName: string }> {
  assertApiReachable();
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão administrativa expirada. Faça login novamente.');
  const idToken = await user.getIdToken();

  const formData = new FormData();
  formData.append('file', file);

  // Sem timeout, uma conexão travada (proxy/rede) deixa o upload "carregando" pra sempre —
  // com AbortController, vira um erro claro depois de alguns minutos.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3 * 60_000);

  try {
    const res = await fetch(`${API_BASE}/api/whatsapp-broadcasts/${id}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
      body: formData,
      cache: 'no-store',
      signal: controller.signal,
    });
    return await parseJsonOrThrow(res);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Upload demorou demais e foi cancelado (mais de 3 minutos). Tente um arquivo menor ou verifique a conexão.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function listBroadcastRecipients(id: string): Promise<BroadcastRecipient[]> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}/recipients`);
  const data = await parseJsonOrThrow<{ recipients: BroadcastRecipient[] }>(res);
  return data.recipients;
}

export async function startBroadcast(id: string): Promise<void> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}/start`, { method: 'POST' });
  await parseJsonOrThrow(res);
}

export async function pauseBroadcast(id: string): Promise<void> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}/pause`, { method: 'POST' });
  await parseJsonOrThrow(res);
}

export async function cancelBroadcast(id: string): Promise<void> {
  const res = await adminFetch(`/api/whatsapp-broadcasts/${id}/cancel`, { method: 'POST' });
  await parseJsonOrThrow(res);
}

/** Parse simples de CSV no navegador — só para preview/mapeamento de colunas antes do upload. */
export function parseCsvPreview(text: string): { headers: string[]; rows: string[][] } {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n').filter((l) => l.trim().length > 0);
  if (!lines.length) return { headers: [], rows: [] };
  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const split = (line: string) => line.split(delimiter).map((f) => f.trim().replace(/^"|"$/g, ''));
  return { headers: split(lines[0]), rows: lines.slice(1, 6).map(split) };
}
