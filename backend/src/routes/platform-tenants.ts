import { Router } from 'express';
import { requirePlatformAdmin, type PlatformAuthInfo } from '../lib/platform-auth.js';
import { INTEGRATION_MODULES, getModuleDefinition } from '../lib/integrations/module-registry.js';
import {
  listKnownTenants,
  listTenantIntegrationLicenses,
  writeTenantModuleLicense,
  buildTenantModuleLicensePublic,
  readTenantModuleLicense,
} from '../lib/integrations/tenant-module-store.js';
import type { IntegrationModuleId } from '../lib/integrations/module-registry.js';

const router = Router();

router.use(requirePlatformAdmin);

function getPlatformAdmin(req: import('express').Request) {
  return (req as import('express').Request & { platformAdmin?: PlatformAuthInfo }).platformAdmin;
}

/** Instituições (tenants) gerenciadas pela plataforma. */
router.get('/tenants', async (_req, res) => {
  const tenants = await listKnownTenants();
  res.json({ tenants });
});

/** Catálogo de módulos de integração (metadados). */
router.get('/integration-modules', (_req, res) => {
  res.json({
    modules: INTEGRATION_MODULES.map((m) => ({
      id: m.id,
      label: m.label,
      category: m.category,
      group: m.group,
      description: m.description,
      implemented: m.implemented,
    })),
  });
});

/** Licenças de integração de um tenant. */
router.get('/tenants/:tenantId/modules', async (req, res) => {
  const tenantId = String(req.params.tenantId ?? '').trim();
  if (!tenantId) {
    res.status(400).json({ error: 'tenantId obrigatório.' });
    return;
  }
  const licenses = await listTenantIntegrationLicenses(tenantId);
  res.json({ tenantId, licenses });
});

/** Ativar/desativar módulo de integração para um tenant (somente superadmin). */
router.put('/tenants/:tenantId/modules/:moduleId', async (req, res) => {
  const tenantId = String(req.params.tenantId ?? '').trim();
  const moduleId = String(req.params.moduleId ?? '').trim() as IntegrationModuleId;
  const def = getModuleDefinition(moduleId);
  if (!tenantId || !def) {
    res.status(404).json({ error: 'Tenant ou módulo não encontrado.' });
    return;
  }

  const body = req.body as { enabled?: boolean; notes?: string };
  if (typeof body.enabled !== 'boolean') {
    res.status(400).json({ error: 'Campo enabled (boolean) é obrigatório.' });
    return;
  }

  const admin = getPlatformAdmin(req);
  try {
    await writeTenantModuleLicense(tenantId, def.id, {
      enabled: body.enabled,
      notes: body.notes,
      updatedBy: admin?.email ?? admin?.uid,
    });
    const doc = await readTenantModuleLicense(tenantId, def.id);
    res.json({
      ok: true,
      license: buildTenantModuleLicensePublic(tenantId, def.id, doc),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao salvar licença.' });
  }
});

export default router;
