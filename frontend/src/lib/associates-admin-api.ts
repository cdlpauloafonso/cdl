import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import {
  API_NOT_CONFIGURED_MESSAGE,
  getApiBaseUrl,
  isApiConfiguredForClient,
} from '@/lib/api-base';
import { getAssociadoById as getAssociadoByIdFirestore, getAssociados as getAssociadosFirestore, type Associado } from '@/lib/firestore';

const API_BASE = getApiBaseUrl();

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

type ListResponse = { associados: Associado[]; tenantId: string; total: number };
type GetResponse = { associado: Associado; tenantId: string };

/**
 * Lista associados via Admin SDK no backend (preferido quando API configurada).
 * Fallback: leitura direta Firestore no cliente.
 */
export async function listAssociadosForAdmin(): Promise<Associado[]> {
  if (!isApiConfiguredForClient()) {
    return getAssociadosFirestore();
  }
  try {
    const res = await adminFetch('/api/admin/associates');
    const body = (await res.json().catch(() => ({}))) as ListResponse & { error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? `Erro ao listar associados (${res.status}).`);
    }
    return body.associados ?? [];
  } catch (err) {
    console.warn('[associates-admin-api] fallback Firestore:', err);
    return getAssociadosFirestore();
  }
}

/**
 * Carrega um associado via API admin; fallback Firestore.
 */
export async function getAssociadoForAdmin(id: string): Promise<Associado | null> {
  if (!isApiConfiguredForClient()) {
    return getAssociadoByIdFirestore(id);
  }
  try {
    const res = await adminFetch(`/api/admin/associates/${encodeURIComponent(id)}`);
    const body = (await res.json().catch(() => ({}))) as GetResponse & { error?: string };
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(body.error ?? `Erro ao carregar associado (${res.status}).`);
    }
    return body.associado ?? null;
  } catch (err) {
    console.warn('[associates-admin-api] fallback Firestore:', err);
    return getAssociadoByIdFirestore(id);
  }
}
