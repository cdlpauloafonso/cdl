import type { FirestoreAssociadoDoc } from './types.js';
import { getAdminFirestore } from '../../lib/firebase-admin.js';

function mapAssociadoDoc(id: string, data: FirebaseFirestore.DocumentData): FirestoreAssociadoDoc {
  return { id, ...data } as FirestoreAssociadoDoc;
}

/** Docs sem tenantId são tratados como pertencentes ao tenant solicitado (legado). */
function belongsToTenant(doc: FirestoreAssociadoDoc, tenantId: string): boolean {
  return (doc.tenantId ?? tenantId) === tenantId;
}

export async function listAssociadosByTenant(tenantId: string): Promise<FirestoreAssociadoDoc[]> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection('associados').orderBy('created_at', 'desc').get();
  return snap.docs
    .map((d) => mapAssociadoDoc(d.id, d.data()))
    .filter((a) => belongsToTenant(a, tenantId));
}

export async function getAssociadosByIds(
  tenantId: string,
  ids: string[],
): Promise<FirestoreAssociadoDoc[]> {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const result: FirestoreAssociadoDoc[] = [];
  const CHUNK_SIZE = 100;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const refs = chunk.map((id) => db.collection('associados').doc(id));
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const doc = mapAssociadoDoc(snap.id, snap.data()!);
      if (belongsToTenant(doc, tenantId)) result.push(doc);
    }
  }
  return result;
}

export async function getAssociadoById(
  tenantId: string,
  id: string,
): Promise<FirestoreAssociadoDoc | null> {
  const db = getAdminFirestore();
  if (!db) throw new Error('Firebase Admin não configurado.');

  const snap = await db.collection('associados').doc(id).get();
  if (!snap.exists) return null;

  const doc = mapAssociadoDoc(snap.id, snap.data()!);
  if (!belongsToTenant(doc, tenantId)) return null;
  return doc;
}
