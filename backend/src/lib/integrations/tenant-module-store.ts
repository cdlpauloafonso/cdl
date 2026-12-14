import admin from 'firebase-admin';
import { getAdminFirestore } from '../firebase-admin.js';
import { DEFAULT_TENANT_ID } from '../tenant.js';
import type { IntegrationModuleId } from './module-registry.js';
import { INTEGRATION_MODULES } from './module-registry.js';

export type TenantModuleLicenseDoc = {
  tenantId: string;
  moduleId: IntegrationModuleId;
  enabled: boolean;
  notes?: string;
  updatedAt?: admin.firestore.Timestamp;
  updatedBy?: string;
};

export type TenantModuleLicensePublic = {
  tenantId: string;
  moduleId: IntegrationModuleId;
  enabled: boolean;
  notes: string;
  explicit: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
};

function licenseDocId(tenantId: string, moduleId: string): string {
  return `${tenantId}__${moduleId}`;
}

export async function readTenantModuleLicense(
  tenantId: string,
  moduleId: IntegrationModuleId,
): Promise<TenantModuleLicenseDoc | null> {
  const db = getAdminFirestore();
  if (!db) return null;
  const snap = await db.collection('tenantModuleLicenses').doc(licenseDocId(tenantId, moduleId)).get();
  if (!snap.exists) return null;
  return (snap.data() as TenantModuleLicenseDoc) ?? null;
}

/**
 * Sem licença explícita: piloto CDL mantém módulos habilitados (compatibilidade).
 * Novos tenants devem receber licenças explícitas pelo superadmin.
 */
export async function isTenantIntegrationModuleEnabled(
  tenantId: string,
  moduleId: IntegrationModuleId,
): Promise<boolean> {
  const doc = await readTenantModuleLicense(tenantId, moduleId);
  if (!doc) {
    return tenantId === DEFAULT_TENANT_ID;
  }
  return Boolean(doc.enabled);
}

export function buildTenantModuleLicensePublic(
  tenantId: string,
  moduleId: IntegrationModuleId,
  doc: TenantModuleLicenseDoc | null,
): TenantModuleLicensePublic {
  const explicit = Boolean(doc);
  const enabled = doc ? Boolean(doc.enabled) : tenantId === DEFAULT_TENANT_ID;
  return {
    tenantId,
    moduleId,
    enabled,
    notes: doc?.notes ?? '',
    explicit,
    updatedAt: doc?.updatedAt?.toDate?.().toISOString() ?? null,
    updatedBy: doc?.updatedBy ?? null,
  };
}

export async function writeTenantModuleLicense(
  tenantId: string,
  moduleId: IntegrationModuleId,
  patch: { enabled: boolean; notes?: string; updatedBy?: string },
): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');

  const data: Record<string, unknown> = {
    tenantId,
    moduleId,
    enabled: patch.enabled,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (typeof patch.notes === 'string') data.notes = patch.notes;
  if (patch.updatedBy) data.updatedBy = patch.updatedBy;

  await db
    .collection('tenantModuleLicenses')
    .doc(licenseDocId(tenantId, moduleId))
    .set(data, { merge: true });
}

export type TenantSummary = {
  id: string;
  name: string;
  status: 'active' | 'disabled';
};

/** Lista tenants conhecidos (Firestore + tenant padrão do ambiente). */
export async function listKnownTenants(): Promise<TenantSummary[]> {
  const db = getAdminFirestore();
  const map = new Map<string, TenantSummary>();

  const defaultId = process.env.DEFAULT_TENANT_ID?.trim() || DEFAULT_TENANT_ID;
  map.set(defaultId, {
    id: defaultId,
    name: process.env.DEFAULT_TENANT_NAME?.trim() || 'CDL Paulo Afonso',
    status: 'active',
  });

  if (db) {
    const snap = await db.collection('tenants').get();
    for (const doc of snap.docs) {
      const data = doc.data() as { name?: string; status?: string };
      map.set(doc.id, {
        id: doc.id,
        name: data.name?.trim() || doc.id,
        status: data.status === 'disabled' ? 'disabled' : 'active',
      });
    }
  }

  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function listTenantIntegrationLicenses(tenantId: string): Promise<TenantModuleLicensePublic[]> {
  return Promise.all(
    INTEGRATION_MODULES.map(async (def) => {
      const doc = await readTenantModuleLicense(tenantId, def.id);
      return buildTenantModuleLicensePublic(tenantId, def.id, doc);
    }),
  );
}
