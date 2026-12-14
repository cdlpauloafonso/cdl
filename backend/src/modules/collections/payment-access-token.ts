import crypto from 'node:crypto';
import admin from 'firebase-admin';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import type { FirestorePaymentAccessTokenDoc } from './types.js';

const COLLECTION = 'paymentAccessTokens';
const TTL_HOURS = 72;

function frontendBaseUrl(): string {
  return (process.env.FRONTEND_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export function buildPaymentPageUrl(token: string): string {
  return `${frontendBaseUrl()}/pagar?t=${encodeURIComponent(token)}`;
}

export async function createPaymentAccessToken(input: {
  tenantId: string;
  membershipInvoiceId: string;
  associateId: string;
}): Promise<{ token: string; url: string; expiresAt: string }> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const token = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + TTL_HOURS * 60 * 60 * 1000).toISOString();

  const doc: Omit<FirestorePaymentAccessTokenDoc, 'token'> & { token: string } = {
    token,
    tenantId: input.tenantId,
    membershipInvoiceId: input.membershipInvoiceId,
    associateId: input.associateId,
    expiresAt,
    created_at: admin.firestore.FieldValue.serverTimestamp(),
  };

  await db.collection(COLLECTION).doc(token).set(doc);
  return { token, url: buildPaymentPageUrl(token), expiresAt };
}

export async function getValidPaymentAccessToken(
  token: string,
): Promise<FirestorePaymentAccessTokenDoc | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const trimmed = token.trim();
  if (!trimmed) return null;

  const snap = await db.collection(COLLECTION).doc(trimmed).get();
  if (!snap.exists) return null;

  const data = snap.data() as FirestorePaymentAccessTokenDoc;
  if (new Date(data.expiresAt).getTime() < Date.now()) return null;
  return { ...data, token: trimmed };
}

/** Reutiliza token válido existente ou cria novo. */
export async function getOrCreatePaymentAccessToken(input: {
  tenantId: string;
  membershipInvoiceId: string;
  associateId: string;
}): Promise<{ token: string; url: string; expiresAt: string }> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(COLLECTION)
    .where('tenantId', '==', input.tenantId)
    .where('membershipInvoiceId', '==', input.membershipInvoiceId)
    .get();

  const now = Date.now();
  for (const doc of snap.docs) {
    const data = doc.data() as FirestorePaymentAccessTokenDoc;
    if (new Date(data.expiresAt).getTime() > now) {
      const token = doc.id;
      return { token, url: buildPaymentPageUrl(token), expiresAt: data.expiresAt };
    }
  }

  return createPaymentAccessToken(input);
}
