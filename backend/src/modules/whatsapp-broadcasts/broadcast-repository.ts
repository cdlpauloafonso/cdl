import admin from 'firebase-admin';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import type { BroadcastMessageBlock, BroadcastStatus, FirestoreWhatsAppBroadcastDoc } from './types.js';

const COLLECTION = 'whatsappBroadcasts';

function mapDoc(id: string, data: FirebaseFirestore.DocumentData): FirestoreWhatsAppBroadcastDoc {
  return { id, ...data } as FirestoreWhatsAppBroadcastDoc;
}

export async function listBroadcasts(tenantId: string): Promise<FirestoreWhatsAppBroadcastDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(COLLECTION).where('tenantId', '==', tenantId).get();
  return snap.docs
    .map((d) => mapDoc(d.id, d.data()))
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

export async function getBroadcast(
  tenantId: string,
  id: string,
): Promise<FirestoreWhatsAppBroadcastDoc | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(COLLECTION).doc(id).get();
  if (!snap.exists) return null;
  const doc = mapDoc(snap.id, snap.data()!);
  if (doc.tenantId !== tenantId) return null;
  return doc;
}

export async function createBroadcast(input: {
  tenantId: string;
  name: string;
  messageBlocks: BroadcastMessageBlock[];
  variableTokens: string[];
  delayMinSec: number;
  delayMaxSec: number;
  createdBy: string;
}): Promise<FirestoreWhatsAppBroadcastDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const ref = db.collection(COLLECTION).doc();
  const data: Omit<FirestoreWhatsAppBroadcastDoc, 'id'> = {
    tenantId: input.tenantId,
    name: input.name,
    status: 'draft',
    messageBlocks: input.messageBlocks,
    variableTokens: input.variableTokens,
    delayMinSec: input.delayMinSec,
    delayMaxSec: input.delayMaxSec,
    audienceSource: 'associados',
    totalRecipients: 0,
    sentCount: 0,
    failedCount: 0,
    skippedCount: 0,
    createdBy: input.createdBy,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  await ref.set(data);
  return { id: ref.id, ...data };
}

export async function updateBroadcastDraft(
  tenantId: string,
  id: string,
  patch: Partial<
    Pick<FirestoreWhatsAppBroadcastDoc, 'name' | 'messageBlocks' | 'variableTokens' | 'delayMinSec' | 'delayMaxSec'>
  >,
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const existing = await getBroadcast(tenantId, id);
  if (!existing) throw new Error('Campanha não encontrada.');
  if (existing.status !== 'draft') throw new Error('Só é possível editar campanhas em rascunho.');

  const data: Record<string, unknown> = { ...patch, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
  await db.collection(COLLECTION).doc(id).set(data, { merge: true });
}

export async function setBroadcastAudience(
  id: string,
  input: { audienceSource: 'associados' | 'csv'; audienceFilter?: { status?: string }; totalRecipients: number },
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  await db
    .collection(COLLECTION)
    .doc(id)
    .set(
      {
        audienceSource: input.audienceSource,
        audienceFilter: input.audienceFilter ?? null,
        totalRecipients: input.totalRecipients,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
}

export async function setBroadcastStatus(id: string, status: BroadcastStatus): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  await db
    .collection(COLLECTION)
    .doc(id)
    .set({ status, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
}

export async function setBroadcastNextEligible(id: string, nextSendEligibleAt: string | null): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  await db.collection(COLLECTION).doc(id).set({ nextSendEligibleAt }, { merge: true });
}

export async function incrementBroadcastCounters(
  id: string,
  field: 'sentCount' | 'failedCount' | 'skippedCount',
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  await db
    .collection(COLLECTION)
    .doc(id)
    .set({ [field]: admin.firestore.FieldValue.increment(1) }, { merge: true });
}

export async function deleteBroadcastDraft(tenantId: string, id: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const doc = await getBroadcast(tenantId, id);
  if (!doc) return;
  if (doc.status !== 'draft') throw new Error('Só é possível excluir campanhas em rascunho.');
  await db.collection(COLLECTION).doc(id).delete();
}

/** Campanhas com status "sending" em qualquer tenant — usado pelo worker de disparo. */
export async function listSendingBroadcasts(): Promise<FirestoreWhatsAppBroadcastDoc[]> {
  const db = getAdminFirestore();
  if (!db) return [];

  const snap = await db.collection(COLLECTION).where('status', '==', 'sending').get();
  return snap.docs.map((d) => mapDoc(d.id, d.data()));
}
