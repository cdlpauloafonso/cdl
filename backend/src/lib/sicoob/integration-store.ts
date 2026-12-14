/**
 * Persistência das credenciais Sicoob em Firestore (integrations/sicoob).
 *
 * Mesmo padrão do Asaas (backend/src/lib/asaas/integration-store.ts), com um campo
 * a mais: o certificado mTLS (.pfx) armazenado como base64, criptografado igual a
 * qualquer outro segredo via protectSecretForStorage/revealSecretFromStorage.
 *
 * Acesso só pelo backend via Admin SDK. Nunca retornar segredos/certificado para o navegador.
 */
import admin from 'firebase-admin';
import { getAdminFirestore } from '../firebase-admin.js';
import { protectSecretForStorage, revealSecretFromStorage } from '../integrations/secret-crypto.js';

export type SicoobEnvironment = 'sandbox' | 'production';

export type SicoobIntegrationDoc = {
  environment?: SicoobEnvironment;
  enabled?: boolean;
  clientId?: string;
  clientSecret?: string;
  certificateBase64?: string;
  certificatePassphrase?: string;
  pixKey?: string;
  webhookToken?: string;
  /** Dados de contrato Sicoob para boleto (Cobrança Bancária V3) — não é segredo. */
  numeroCliente?: number;
  numeroContaCorrente?: number;
  codigoModalidade?: number;
  updatedAt?: admin.firestore.Timestamp;
  updatedBy?: string;
};

export type SicoobIntegrationPublic = {
  environment: SicoobEnvironment;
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

const COLLECTION = 'integrations';

/** Documento por tenant — `integrations/{tenantId}__sicoob` (nunca mais um doc global único). */
function docId(tenantId: string): string {
  return `${tenantId}__sicoob`;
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

export async function readSicoobIntegrationDoc(tenantId: string): Promise<SicoobIntegrationDoc | null> {
  const db = getAdminFirestore();
  if (!db) return null;
  const snap = await db.collection(COLLECTION).doc(docId(tenantId)).get();
  if (!snap.exists) return null;
  return (snap.data() as SicoobIntegrationDoc) ?? null;
}

export type SicoobIntegrationPatch = Partial<
  Pick<
    SicoobIntegrationDoc,
    | 'environment'
    | 'enabled'
    | 'clientId'
    | 'clientSecret'
    | 'certificateBase64'
    | 'certificatePassphrase'
    | 'pixKey'
    | 'webhookToken'
    | 'numeroCliente'
    | 'numeroContaCorrente'
    | 'codigoModalidade'
  >
> & { updatedBy?: string };

/**
 * Salva parcialmente. Strings vazias/undefined são ignoradas (não apagam o valor anterior).
 * clientId e pixKey não são segredo — gravados em texto plano para exibição na UI.
 */
export async function writeSicoobIntegrationDoc(tenantId: string, patch: SicoobIntegrationPatch): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const data: Record<string, unknown> = {};
  if (patch.environment === 'sandbox' || patch.environment === 'production') {
    data.environment = patch.environment;
  }
  if (typeof patch.enabled === 'boolean') data.enabled = patch.enabled;

  const trimNonEmpty = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const t = v.trim();
    return t.length > 0 ? t : null;
  };

  const clientId = trimNonEmpty(patch.clientId);
  if (clientId) data.clientId = clientId;

  const pixKeyPlain = trimNonEmpty(patch.pixKey);
  if (pixKeyPlain) data.pixKey = pixKeyPlain;

  if (typeof patch.numeroCliente === 'number') data.numeroCliente = patch.numeroCliente;
  if (typeof patch.numeroContaCorrente === 'number') data.numeroContaCorrente = patch.numeroContaCorrente;
  if (typeof patch.codigoModalidade === 'number') data.codigoModalidade = patch.codigoModalidade;

  const clientSecret = trimNonEmpty(patch.clientSecret);
  if (clientSecret) data.clientSecret = protectSecretForStorage(clientSecret);

  const certificateBase64 = trimNonEmpty(patch.certificateBase64);
  if (certificateBase64) data.certificateBase64 = protectSecretForStorage(certificateBase64);

  const certificatePassphrase = trimNonEmpty(patch.certificatePassphrase);
  if (certificatePassphrase) data.certificatePassphrase = protectSecretForStorage(certificatePassphrase);

  const webhookToken = trimNonEmpty(patch.webhookToken);
  if (webhookToken) data.webhookToken = protectSecretForStorage(webhookToken);

  if (Object.keys(data).length === 0) return;

  data.tenantId = tenantId;
  data.updatedAt = admin.firestore.FieldValue.serverTimestamp();
  if (patch.updatedBy) data.updatedBy = patch.updatedBy;

  await db.collection(COLLECTION).doc(docId(tenantId)).set(data, { merge: true });
}

export type SicoobIntegrationSecretField = 'clientSecret' | 'certificateBase64' | 'certificatePassphrase' | 'webhookToken';

export async function clearSicoobIntegrationSecret(
  tenantId: string,
  field: SicoobIntegrationSecretField,
  updatedBy?: string,
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');
  await db
    .collection(COLLECTION)
    .doc(docId(tenantId))
    .set(
      {
        [field]: admin.firestore.FieldValue.delete(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(updatedBy ? { updatedBy } : {}),
      },
      { merge: true },
    );
}

export function buildIntegrationPublic(
  doc: SicoobIntegrationDoc | null,
  fallback: {
    environment: SicoobEnvironment;
    enabled: boolean;
    clientId: string;
    clientSecret: string;
    certificateBase64: string;
    pixKey: string;
    webhookToken: string;
    numeroCliente: number | null;
    numeroContaCorrente: number | null;
    codigoModalidade: number | null;
  },
): SicoobIntegrationPublic {
  const environment: SicoobEnvironment =
    doc?.environment === 'production' || doc?.environment === 'sandbox' ? doc.environment : fallback.environment;

  const enabled = typeof doc?.enabled === 'boolean' ? doc.enabled : fallback.enabled;
  const clientId = doc?.clientId?.trim() || fallback.clientId || '';
  const pixKey = doc?.pixKey?.trim() || fallback.pixKey || '';
  const clientSecret = revealSecretFromStorage(doc?.clientSecret) || fallback.clientSecret || '';
  const certificateBase64 = revealSecretFromStorage(doc?.certificateBase64) || fallback.certificateBase64 || '';
  const webhookToken = revealSecretFromStorage(doc?.webhookToken) || fallback.webhookToken || '';
  const numeroCliente = doc?.numeroCliente ?? fallback.numeroCliente;
  const numeroContaCorrente = doc?.numeroContaCorrente ?? fallback.numeroContaCorrente;
  const codigoModalidade = doc?.codigoModalidade ?? fallback.codigoModalidade;

  const updatedAtIso = doc?.updatedAt?.toDate?.().toISOString() ?? null;
  const source: SicoobIntegrationPublic['source'] = doc ? 'firestore' : clientId || certificateBase64 ? 'env' : 'none';

  return {
    environment,
    enabled,
    clientId,
    hasClientSecret: Boolean(clientSecret),
    hasCertificate: Boolean(certificateBase64),
    hasPixKey: Boolean(pixKey),
    hasWebhookToken: Boolean(webhookToken),
    clientSecretMasked: maskSecret(clientSecret),
    pixKeyMasked: maskSecret(pixKey),
    webhookTokenMasked: maskSecret(webhookToken),
    numeroCliente: numeroCliente ?? null,
    numeroContaCorrente: numeroContaCorrente ?? null,
    codigoModalidade: codigoModalidade ?? null,
    updatedAt: updatedAtIso,
    updatedBy: doc?.updatedBy ?? null,
    source,
  };
}
