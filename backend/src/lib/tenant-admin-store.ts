/**
 * Vínculo admin ↔ tenant — quem pode gerenciar credenciais/configurações de qual instituição.
 *
 * Fatia mínima e pragmática do RBAC alvo (docs/architecture/roles-permissions.md, Etapa 6, não
 * implementado): sem papéis granulares, sem permissões por módulo, sem impersonação — só
 * "este uid pode agir por este tenant, sim ou não". Mesmo padrão de `admins`/`platformAdmins`
 * (backend/src/lib/admin-auth.ts, backend/src/lib/platform-auth.ts) e mesma convenção de doc id
 * composto de `tenantModuleLicenses` (backend/src/lib/integrations/tenant-module-store.ts).
 *
 * Acesso só via Admin SDK — regras do Firestore bloqueiam o cliente (allow read, write: if false).
 */
import admin from 'firebase-admin';
import { getAdminFirestore } from './firebase-admin.js';

export type TenantAdminStatus = 'active' | 'removed';

export type TenantAdminDoc = {
  tenantId: string;
  uid: string;
  email?: string;
  status: TenantAdminStatus;
  createdAt?: admin.firestore.Timestamp;
  createdBy?: string;
};

const COLLECTION = 'tenantAdmins';

function docId(tenantId: string, uid: string): string {
  return `${tenantId}__${uid}`;
}

export async function isTenantAdmin(tenantId: string, uid: string): Promise<boolean> {
  const db = getAdminFirestore();
  if (!db) return false;
  const snap = await db.collection(COLLECTION).doc(docId(tenantId, uid)).get();
  if (!snap.exists) return false;
  const data = snap.data() as TenantAdminDoc;
  return data.status !== 'removed';
}

export async function grantTenantAdmin(input: {
  tenantId: string;
  uid: string;
  email?: string;
  createdBy?: string;
}): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');
  await db
    .collection(COLLECTION)
    .doc(docId(input.tenantId, input.uid))
    .set(
      {
        tenantId: input.tenantId,
        uid: input.uid,
        email: input.email,
        status: 'active',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(input.createdBy ? { createdBy: input.createdBy } : {}),
      },
      { merge: true },
    );
}

export async function revokeTenantAdmin(tenantId: string, uid: string): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');
  await db.collection(COLLECTION).doc(docId(tenantId, uid)).set({ status: 'removed' }, { merge: true });
}

export async function listTenantAdmins(tenantId: string): Promise<TenantAdminDoc[]> {
  const db = getAdminFirestore();
  if (!db) return [];
  const snap = await db.collection(COLLECTION).where('tenantId', '==', tenantId).get();
  return snap.docs.map((d) => d.data() as TenantAdminDoc).filter((d) => d.status !== 'removed');
}
