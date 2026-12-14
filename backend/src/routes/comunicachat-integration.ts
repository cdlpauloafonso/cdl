import { Router } from 'express';
import { requireAdminAuth, type AdminAuthInfo } from '../lib/admin-auth.js';
import { requireTenantAccess } from '../lib/tenant-access.js';
import { validateComunicaChatToken } from '../lib/comunicachat/client.js';
import { getComunicaChatEffectiveConfig } from '../lib/comunicachat/effective-config.js';
import {
  buildComunicaChatIntegrationPublic,
  clearComunicaChatClientToken,
  readComunicaChatIntegrationDoc,
  writeComunicaChatIntegrationDoc,
  type ComunicaChatIntegrationPatch,
} from '../lib/comunicachat/integration-store.js';
import { resolveTenantId } from '../lib/tenant.js';
import { isTenantIntegrationModuleEnabled } from '../lib/integrations/tenant-module-store.js';

const router = Router();

function envFallbackForPublic() {
  return {
    enabled: process.env.COMUNICACHAT_ENABLED === 'true',
    clientToken: process.env.COMUNICACHAT_CLIENT_TOKEN?.trim() ?? '',
    channelId: (process.env.COMUNICACHAT_CHANNEL_ID?.trim() ?? '').replace(/\D/g, ''),
  };
}

router.get('/status', async (_req, res) => {
  const cfg = await getComunicaChatEffectiveConfig();
  res.json({
    enabled: cfg.enabled,
    providerReady: cfg.providerReady,
    channelId: cfg.channelId,
    source: cfg.source,
  });
});

router.get('/integration/status', requireAdminAuth, async (req, res) => {
  const cfg = await getComunicaChatEffectiveConfig(resolveTenantId(req));
  res.json({
    enabled: cfg.enabled,
    providerReady: cfg.providerReady,
    channelId: cfg.channelId,
    source: cfg.source,
  });
});

router.get('/integration', requireAdminAuth, requireTenantAccess, async (req, res) => {
  const tenantId = resolveTenantId(req);
  const cfg = await getComunicaChatEffectiveConfig(tenantId);
  const doc = await readComunicaChatIntegrationDoc(tenantId).catch(() => null);
  const platformEnabled = await isTenantIntegrationModuleEnabled(tenantId, 'comunicachat');
  const fallback = envFallbackForPublic();
  res.json({
    ...buildComunicaChatIntegrationPublic(doc, fallback),
    platformEnabled,
    providerReady: cfg.providerReady,
  });
});

router.put('/integration', requireAdminAuth, requireTenantAccess, async (req, res) => {
  const tenantId = resolveTenantId(req);
  const platformEnabled = await isTenantIntegrationModuleEnabled(tenantId, 'comunicachat');
  if (!platformEnabled) {
    res.status(403).json({
      error: 'Módulo ComunicaChat não liberado para sua instituição. Contate o superadmin da plataforma.',
    });
    return;
  }

  const body = (req.body ?? {}) as Partial<ComunicaChatIntegrationPatch> & {
    clearClientToken?: boolean;
  };
  const updatedBy =
    (req as typeof req & { admin?: AdminAuthInfo }).admin?.email ??
    (req as typeof req & { admin?: AdminAuthInfo }).admin?.uid ??
    null;

  try {
    const patch: ComunicaChatIntegrationPatch = {
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.clientToken === 'string' ? { clientToken: body.clientToken } : {}),
      ...(typeof body.channelId === 'string' ? { channelId: body.channelId } : {}),
      ...(updatedBy ? { updatedBy } : {}),
    };

    await writeComunicaChatIntegrationDoc(tenantId, patch);
    if (body.clearClientToken) {
      await clearComunicaChatClientToken(tenantId, updatedBy ?? undefined);
    }

    const cfg = await getComunicaChatEffectiveConfig(tenantId);
    const doc = await readComunicaChatIntegrationDoc(tenantId);
    res.json({
      ...buildComunicaChatIntegrationPublic(doc, envFallbackForPublic()),
      platformEnabled,
      providerReady: cfg.providerReady,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao salvar integração ComunicaChat';
    const status = message === 'FIREBASE_ADMIN_NOT_CONFIGURED' ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

router.post('/integration/test', requireAdminAuth, requireTenantAccess, async (req, res) => {
  const cfg = await getComunicaChatEffectiveConfig(resolveTenantId(req));
  if (!cfg.providerReady) {
    res.status(503).json({
      ok: false,
      error: 'ComunicaChat não configurado (client-token e número do bot obrigatórios).',
    });
    return;
  }

  const result = await validateComunicaChatToken(cfg.clientToken);
  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.message });
    return;
  }

  res.json({
    ok: true,
    channelId: cfg.channelId,
    accountName: result.name ?? null,
    accountId: result.id ?? null,
  });
});

export default router;
