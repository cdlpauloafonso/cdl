/**
 * Persistência das credenciais SPC Brasil em Firestore (`integrations/{tenantId}__spc`).
 * Acesso só pelo backend via Admin SDK.
 */
import admin from 'firebase-admin';
import { getAdminFirestore } from '../firebase-admin.js';
import { protectSecretForStorage, revealSecretFromStorage } from '../integrations/secret-crypto.js';

export type SpcEnvironment = 'homolog' | 'prod';

export type SpcIntegrationDoc = {
  environment?: SpcEnvironment;
  enabled?: boolean;
  username?: string;
  password?: string;
  stationCode?: string;
  operatorCode?: string;
  updatedAt?: admin.firestore.Timestamp;
  updatedBy?: string;
};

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

export type SpcRuntimeConfig = {
  environment: SpcEnvironment;
  enabled: boolean;
  username: string;
  password: string;
  stationCode: string | null;
  operatorCode: string | null;
  source: SpcIntegrationPublic['source'];
};

const COLLECTION = 'integrations';

function docId(tenantId: string): string {
  return `${tenantId}__spc`;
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

export async function readSpcIntegrationDoc(tenantId: string): Promise<SpcIntegrationDoc | null> {
  const db = getAdminFirestore();
  if (!db) return null;
  const snap = await db.collection(COLLECTION).doc(docId(tenantId)).get();
  if (!snap.exists) return null;
  return (snap.data() as SpcIntegrationDoc) ?? null;
}

export type SpcIntegrationPatch = Partial<
  Pick<SpcIntegrationDoc, 'environment' | 'enabled' | 'username' | 'password' | 'stationCode' | 'operatorCode'>
> & {
  updatedBy?: string;
};

export async function writeSpcIntegrationDoc(tenantId: string, patch: SpcIntegrationPatch): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const data: Record<string, unknown> = {};
  if (patch.environment === 'homolog' || patch.environment === 'prod') {
    data.environment = patch.environment;
  }
  if (typeof patch.enabled === 'boolean') data.enabled = patch.enabled;

  const trimNonEmpty = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const t = v.trim();
    return t.length > 0 ? t : null;
  };

  const username = trimNonEmpty(patch.username);
  if (username) data.username = username;

  const password = trimNonEmpty(patch.password);
  if (password) data.password = protectSecretForStorage(password);

  const stationCode = trimNonEmpty(patch.stationCode);
  if (stationCode) data.stationCode = stationCode;

  const operatorCode = trimNonEmpty(patch.operatorCode);
  if (operatorCode) data.operatorCode = operatorCode;

  if (Object.keys(data).length === 0) return;

  data.tenantId = tenantId;
  data.updatedAt = admin.firestore.FieldValue.serverTimestamp();
  if (patch.updatedBy) data.updatedBy = patch.updatedBy;

  await db.collection(COLLECTION).doc(docId(tenantId)).set(data, { merge: true });
}

export async function clearSpcIntegrationPassword(tenantId: string, updatedBy?: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');
  await db
    .collection(COLLECTION)
    .doc(docId(tenantId))
    .set(
      {
        password: admin.firestore.FieldValue.delete(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(updatedBy ? { updatedBy } : {}),
      },
      { merge: true }
    );
}

export function envFallbackForSpc(): {
  environment: SpcEnvironment;
  enabled: boolean;
  username: string;
  password: string;
  stationCode: string;
  operatorCode: string;
} {
  const envRaw = (process.env.SPC_ENV ?? 'homolog').trim().toLowerCase();
  const environment: SpcEnvironment = envRaw === 'prod' || envRaw === 'production' ? 'prod' : 'homolog';
  return {
    environment,
    enabled: process.env.SPC_ENABLED !== 'false',
    username: process.env.SPC_WS_USERNAME?.trim() ?? '',
    password: process.env.SPC_WS_PASSWORD?.trim() ?? '',
    stationCode: process.env.SPC_STATION_CODE?.trim() ?? '',
    operatorCode: process.env.SPC_OPERATOR_CODE?.trim() ?? '',
  };
}

export function buildSpcIntegrationPublic(
  doc: SpcIntegrationDoc | null,
  fallback = envFallbackForSpc()
): SpcIntegrationPublic {
  const environment: SpcEnvironment =
    doc?.environment === 'prod' || doc?.environment === 'homolog' ? doc.environment : fallback.environment;

  const enabled = typeof doc?.enabled === 'boolean' ? doc.enabled : fallback.enabled;

  const username = (doc?.username?.trim() || fallback.username || '').trim();
  const password = revealSecretFromStorage(doc?.password) || fallback.password || '';

  const stationCode = doc?.stationCode?.trim() || fallback.stationCode || '';
  const operatorCode = doc?.operatorCode?.trim() || fallback.operatorCode || '';

  const updatedAtIso = doc?.updatedAt?.toDate?.().toISOString() ?? null;
  const source: SpcIntegrationPublic['source'] = doc
    ? 'firestore'
    : username || password
      ? 'env'
      : 'none';

  return {
    environment,
    enabled,
    username,
    hasPassword: Boolean(password),
    passwordMasked: maskSecret(password),
    stationCode: stationCode || null,
    operatorCode: operatorCode || null,
    updatedAt: updatedAtIso,
    updatedBy: doc?.updatedBy ?? null,
    source,
  };
}

/** Credenciais efetivas (Firestore + .env), sem expor na API. */
export function buildSpcRuntimeConfig(
  doc: SpcIntegrationDoc | null,
  fallback = envFallbackForSpc()
): SpcRuntimeConfig {
  const pub = buildSpcIntegrationPublic(doc, fallback);
  const password = revealSecretFromStorage(doc?.password) || fallback.password || '';
  return {
    environment: pub.environment,
    enabled: pub.enabled,
    username: pub.username,
    password,
    stationCode: pub.stationCode,
    operatorCode: pub.operatorCode,
    source: pub.source,
  };
}

export async function getSpcRuntimeConfig(tenantId: string): Promise<SpcRuntimeConfig> {
  const fallback = envFallbackForSpc();
  let doc: SpcIntegrationDoc | null = null;
  try {
    doc = await readSpcIntegrationDoc(tenantId);
  } catch {
    doc = null;
  }
  return buildSpcRuntimeConfig(doc, fallback);
}