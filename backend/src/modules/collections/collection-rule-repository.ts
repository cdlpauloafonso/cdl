import admin from 'firebase-admin';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import { defaultCollectionRule } from './default-rule.js';
import type { FirestoreCollectionRuleDoc } from './types.js';

const COLLECTION = 'collectionRules';

export async function getCollectionRule(tenantId: string): Promise<FirestoreCollectionRuleDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection(COLLECTION).doc(tenantId).get();
  if (!snap.exists) return defaultCollectionRule(tenantId);

  const data = snap.data() as FirestoreCollectionRuleDoc;
  return {
    ...defaultCollectionRule(tenantId),
    ...data,
    tenantId,
    milestones: data.milestones?.length ? data.milestones : defaultCollectionRule(tenantId).milestones,
  };
}

export async function saveCollectionRule(
  tenantId: string,
  patch: Partial<Pick<FirestoreCollectionRuleDoc, 'name' | 'milestones' | 'maxMessagesPerDay' | 'enabled'>>,
): Promise<FirestoreCollectionRuleDoc> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const data: Record<string, unknown> = { tenantId, updated_at: admin.firestore.FieldValue.serverTimestamp() };
  if (typeof patch.name === 'string') data.name = patch.name;
  if (Array.isArray(patch.milestones)) data.milestones = patch.milestones;
  if (typeof patch.maxMessagesPerDay === 'number') data.maxMessagesPerDay = patch.maxMessagesPerDay;
  if (typeof patch.enabled === 'boolean') data.enabled = patch.enabled;

  await db.collection(COLLECTION).doc(tenantId).set(data, { merge: true });
  return getCollectionRule(tenantId);
}
