/**
 * Credenciais ComunicaChat em Firestore (integrations/comunicachat).
 * Acesso somente via Admin SDK — regras bloqueiam o cliente.
 */
import admin from 'firebase-admin';
import { getAdminFirestore } from '../firebase-admin.js';
import { protectSecretForStorage, revealSecretFromStorage } from '../integrations/secret-crypto.js';

export type ComunicaChatIntegrationDoc = {
  enabled?: boolean;
  clientToken?: string;
  /** Número do bot WhatsApp (ex.: 5575999999999). */
  channelId?: string;
  updatedAt?: admin.firestore.Timestamp;
  updatedBy?: string;
};

export type ComunicaChatIntegrationPublic = {
  enabled: boolean;
  hasClientToken: boolean;
  clientTokenMasked: string;
  channelId: string;
  updatedAt: string | null;
  updatedBy: string | null;
  source: 'firestore' | 'env' | 'none';
};

const COLLECTION = 'integrations';

/** Documento por tenant — `integrations/{tenantId}__comunicachat` (nunca mais um doc global único). */
function docId(tenantId: string): string {
  return `${tenantId}__comunicachat`;
}

export function maskSecret(value: string | undefined | null): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  const len = raw.length;
  if (len <= 4) return '••••';
  const tail = raw.slice(-4);
  const dots = '•'.repeat(Math.max(4, Math.min(20, len - 4)));
  return `${dots}${tail}`;
}

export async function readComunicaChatIntegrationDoc(
  tenantId: string,
): Promise<ComunicaChatIntegrationDoc | null> {
  const db = getAdminFirestore();
  if (!db) return null;
  const snap = await db.collection(COLLECTION).doc(docId(tenantId)).get();
  if (!snap.exists) return null;
  return (snap.data() as ComunicaChatIntegrationDoc) ?? null;
}

export type ComunicaChatIntegrationPatch = Partial<
  Pick<ComunicaChatIntegrationDoc, 'enabled' | 'clientToken' | 'channelId'>
> & {
  updatedBy?: string;
};

function trimNonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const t = value.trim();
  return t || undefined;
}

export async function writeComunicaChatIntegrationDoc(
  tenantId: string,
  patch: ComunicaChatIntegrationPatch,
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const data: Record<string, unknown> = {};
  if (typeof patch.enabled === 'boolean') data.enabled = patch.enabled;

  const token = trimNonEmpty(patch.clientToken);
  if (token) data.clientToken = protectSecretForStorage(token);

  const channelId = trimNonEmpty(patch.channelId);
  if (channelId) data.channelId = channelId.replace(/\D/g, '');

  if (patch.updatedBy) data.updatedBy = patch.updatedBy;
  data.tenantId = tenantId;
  data.updatedAt = admin.firestore.FieldValue.serverTimestamp();

  await db.collection(COLLECTION).doc(docId(tenantId)).set(data, { merge: true });
}

export async function clearComunicaChatClientToken(tenantId: string, updatedBy?: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');
  await db
    .collection(COLLECTION)
    .doc(docId(tenantId))
    .set(
      {
        clientToken: admin.firestore.FieldValue.delete(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(updatedBy ? { updatedBy } : {}),
      },
      { merge: true },
    );
}

export function buildComunicaChatIntegrationPublic(
  doc: ComunicaChatIntegrationDoc | null,
  fallback: {
    enabled: boolean;
    clientToken: string;
    channelId: string;
  },
): ComunicaChatIntegrationPublic {
  const enabled = typeof doc?.enabled === 'boolean' ? doc.enabled : fallback.enabled;
  const token = revealSecretFromStorage(doc?.clientToken) || fallback.clientToken || '';
  const channelId = doc?.channelId?.trim() || fallback.channelId || '';

  const hasFirestoreSecrets = Boolean(doc?.clientToken?.trim());
  const source: ComunicaChatIntegrationPublic['source'] = hasFirestoreSecrets
    ? 'firestore'
    : fallback.clientToken
      ? 'env'
      : 'none';

  return {
    enabled,
    hasClientToken: Boolean(token),
    clientTokenMasked: maskSecret(token),
    channelId,
    updatedAt: doc?.updatedAt?.toDate?.()?.toISOString?.() ?? null,
    updatedBy: doc?.updatedBy ?? null,
    source,
  };
}
