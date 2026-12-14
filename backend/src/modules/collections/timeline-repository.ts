import admin from 'firebase-admin';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import type {
  CollectionChannel,
  CollectionMilestoneCode,
  CollectionTimelineStatus,
  FirestoreCollectionTimelineDoc,
} from './types.js';

const COLLECTION = 'collectionTimeline';

function mapDoc(id: string, data: FirebaseFirestore.DocumentData): FirestoreCollectionTimelineDoc {
  return { id, ...data } as FirestoreCollectionTimelineDoc;
}

export async function hasTimelineEntry(
  tenantId: string,
  invoiceId: string,
  milestoneCode: CollectionMilestoneCode,
  channel: CollectionChannel,
): Promise<boolean> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(COLLECTION)
    .where('tenantId', '==', tenantId)
    .where('membershipInvoiceId', '==', invoiceId)
    .where('milestoneCode', '==', milestoneCode)
    .where('channel', '==', channel)
    .limit(1)
    .get();

  return !snap.empty;
}

export async function countSentToday(tenantId: string, runDate: string): Promise<number> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(COLLECTION)
    .where('tenantId', '==', tenantId)
    .where('status', '==', 'sent')
    .get();

  return snap.docs.filter((d) => String(d.data().sentAt ?? '').slice(0, 10) === runDate).length;
}

export async function writeTimelineEntry(input: {
  tenantId: string;
  membershipInvoiceId: string;
  associateId: string;
  milestoneCode: CollectionMilestoneCode;
  channel: CollectionChannel;
  scheduledFor: string;
  status: CollectionTimelineStatus;
  sentAt?: string | null;
  skipReason?: string;
  messageProviderRef?: string;
}): Promise<FirestoreCollectionTimelineDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const ref = db.collection(COLLECTION).doc();
  const doc: Omit<FirestoreCollectionTimelineDoc, 'id'> = {
    tenantId: input.tenantId,
    membershipInvoiceId: input.membershipInvoiceId,
    associateId: input.associateId,
    milestoneCode: input.milestoneCode,
    channel: input.channel,
    scheduledFor: input.scheduledFor,
    status: input.status,
    sentAt: input.sentAt ?? null,
    skipReason: input.skipReason,
    messageProviderRef: input.messageProviderRef,
    created_at: admin.firestore.FieldValue.serverTimestamp(),
  };
  await ref.set(doc);
  return { id: ref.id, ...doc };
}

export async function listTimelineForInvoice(
  tenantId: string,
  invoiceId: string,
): Promise<FirestoreCollectionTimelineDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db
    .collection(COLLECTION)
    .where('tenantId', '==', tenantId)
    .where('membershipInvoiceId', '==', invoiceId)
    .get();

  return snap.docs
    .map((d) => mapDoc(d.id, d.data()))
    .sort((a, b) => String(b.scheduledFor).localeCompare(String(a.scheduledFor)));
}
