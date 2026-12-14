import { getAdminFirestore } from '../../lib/firebase-admin.js';
import type { BroadcastRecipientStatus, FirestoreWhatsAppBroadcastRecipientDoc } from './types.js';

const COLLECTION = 'whatsappBroadcastRecipients';

function mapDoc(
  id: string,
  data: FirebaseFirestore.DocumentData,
): FirestoreWhatsAppBroadcastRecipientDoc {
  return { id, ...data } as FirestoreWhatsAppBroadcastRecipientDoc;
}

/** Substitui os destinatários de uma campanha (chamado ao (re)definir o público, só permitido em draft). */
export async function replaceBroadcastRecipients(
  tenantId: string,
  broadcastId: string,
  recipients: Array<{ contactId: string; displayName: string; variables: Record<string, string> }>,
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const existing = await db
    .collection(COLLECTION)
    .where('tenantId', '==', tenantId)
    .where('broadcastId', '==', broadcastId)
    .get();

  const batchSize = 400;
  const deletions = existing.docs;
  for (let i = 0; i < deletions.length; i += batchSize) {
    const batch = db.batch();
    for (const doc of deletions.slice(i, i + batchSize)) batch.delete(doc.ref);
    await batch.commit();
  }

  for (let i = 0; i < recipients.length; i += batchSize) {
    const batch = db.batch();
    for (const r of recipients.slice(i, i + batchSize)) {
      const ref = db.collection(COLLECTION).doc();
      const data: Omit<FirestoreWhatsAppBroadcastRecipientDoc, 'id'> = {
        tenantId,
        broadcastId,
        contactId: r.contactId,
        displayName: r.displayName,
        variables: r.variables,
        status: 'pending',
      };
      batch.set(ref, data);
    }
    await batch.commit();
  }
}

export async function listBroadcastRecipients(
  tenantId: string,
  broadcastId: string,
): Promise<FirestoreWhatsAppBroadcastRecipientDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(COLLECTION)
    .where('tenantId', '==', tenantId)
    .where('broadcastId', '==', broadcastId)
    .get();

  return snap.docs.map((d) => mapDoc(d.id, d.data()));
}

/** Qualquer destinatário pendente de uma campanha — a pacing global fica no `nextSendEligibleAt` do broadcast. */
export async function findNextPendingRecipient(
  broadcastId: string,
): Promise<FirestoreWhatsAppBroadcastRecipientDoc | null> {
  const db = getAdminFirestore();
  if (!db) return null;

  const snap = await db
    .collection(COLLECTION)
    .where('broadcastId', '==', broadcastId)
    .where('status', '==', 'pending')
    .limit(1)
    .get();

  if (snap.empty) return null;
  return mapDoc(snap.docs[0].id, snap.docs[0].data());
}

export async function markRecipientSent(recipientId: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  await db.collection(COLLECTION).doc(recipientId).set(
    { status: 'sent' as BroadcastRecipientStatus, sentAt: new Date().toISOString(), error: null },
    { merge: true },
  );
}

export async function markRecipientFailed(recipientId: string, error: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');
  await db.collection(COLLECTION).doc(recipientId).set(
    { status: 'failed' as BroadcastRecipientStatus, error },
    { merge: true },
  );
}
