import admin from 'firebase-admin';
import { getAdminFirestore } from '../firebase-admin.js';
import { protectSecretForStorage, revealSecretFromStorage } from './secret-crypto.js';

export type PlaceholderIntegrationDoc = {
  enabled?: boolean;
  notes?: string;
  apiKey?: string;
  clientId?: string;
  clientSecret?: string;
  updatedAt?: admin.firestore.Timestamp;
  updatedBy?: string;
};

export type PlaceholderIntegrationPublic = {
  moduleId: string;
  enabled: boolean;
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

function mask(value: string): string {
  if (!value) return '';
  if (value.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(16, value.length - 4))}${value.slice(-4)}`;
}

export async function readPlaceholderModule(docId: string): Promise<PlaceholderIntegrationDoc | null> {
  const db = getAdminFirestore();
  if (!db) return null;
  const snap = await db.collection('integrations').doc(docId).get();
  if (!snap.exists) return null;
  return (snap.data() as PlaceholderIntegrationDoc) ?? null;
}

export async function writePlaceholderModule(
  docId: string,
  patch: {
    enabled?: boolean;
    notes?: string;
    apiKey?: string;
    clientId?: string;
    clientSecret?: string;
    updatedBy?: string;
  },
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const data: Record<string, unknown> = {};
  if (typeof patch.enabled === 'boolean') data.enabled = patch.enabled;
  if (typeof patch.notes === 'string') data.notes = patch.notes;
  if (patch.apiKey?.trim()) data.apiKey = protectSecretForStorage(patch.apiKey.trim());
  if (patch.clientId?.trim()) data.clientId = protectSecretForStorage(patch.clientId.trim());
  if (patch.clientSecret?.trim()) data.clientSecret = protectSecretForStorage(patch.clientSecret.trim());
  if (patch.updatedBy) data.updatedBy = patch.updatedBy;
  data.updatedAt = admin.firestore.FieldValue.serverTimestamp();

  await db.collection('integrations').doc(docId).set(data, { merge: true });
}

export function buildPlaceholderPublic(
  moduleId: string,
  doc: PlaceholderIntegrationDoc | null,
): PlaceholderIntegrationPublic {
  const apiKey = revealSecretFromStorage(doc?.apiKey);
  const clientId = revealSecretFromStorage(doc?.clientId);
  const clientSecret = revealSecretFromStorage(doc?.clientSecret);

  return {
    moduleId,
    enabled: Boolean(doc?.enabled),
    configured: Boolean(apiKey || clientId || clientSecret),
    notes: doc?.notes ?? '',
    hasApiKey: Boolean(apiKey),
    hasClientId: Boolean(clientId),
    hasClientSecret: Boolean(clientSecret),
    apiKeyMasked: mask(apiKey),
    clientIdMasked: mask(clientId),
    clientSecretMasked: mask(clientSecret),
    updatedAt: doc?.updatedAt?.toDate?.().toISOString() ?? null,
    updatedBy: doc?.updatedBy ?? null,
  };
}
