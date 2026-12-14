import { Router } from 'express';
import { requireAdminAuth } from '../lib/admin-auth.js';
import { requireTenantAccess } from '../lib/tenant-access.js';
import { resolveTenantId } from '../lib/tenant.js';
import { getSicoobConfigEffective } from '../lib/sicoob/config.js';
import { getSicoobAccessToken, SicoobApiError } from '../lib/sicoob/client.js';
import { handleSicoobPixWebhookPayload } from '../lib/sicoob/webhook-dispatcher.js';
import { clearSicoobDispatcherCache } from '../lib/sicoob/certificate.js';
import {
  buildIntegrationPublic,
  clearSicoobIntegrationSecret,
  readSicoobIntegrationDoc,
  writeSicoobIntegrationDoc,
  type SicoobIntegrationPatch,
} from '../lib/sicoob/integration-store.js';
import type { PixWebhookPayload } from '../lib/sicoob/types.js';

const router = Router();

/** Status da integração (público). Sem segredos. */
router.get('/status', async (_req, res) => {
  const cfg = await getSicoobConfigEffective();
  res.json({
    configured: cfg.enabled,
    environment: cfg.env,
    hasPixKey: Boolean(cfg.pixKey),
    hasBoletoAccount: Boolean(cfg.numeroCliente && cfg.numeroContaCorrente && cfg.codigoModalidade),
  });
});

// Emissão de cobrança Sicoob acontece via POST /api/admin/billing/invoices/:invoiceId/charge
// (mesmo endpoint do Asaas, dispatch por `provider` no body) — ver backend/src/routes/admin-billing.ts.

/** Webhook Pix (Bacen) — registrado no Sicoob apontando para esta rota. */
router.post('/webhook', async (req, res) => {
  const cfg = await getSicoobConfigEffective();
  if (cfg.webhookToken) {
    const headerToken = req.headers['x-sicoob-webhook-token'] as string | undefined;
    if (headerToken !== cfg.webhookToken) {
      res.status(401).json({ error: 'Token de webhook inválido' });
      return;
    }
  }

  try {
    await handleSicoobPixWebhookPayload(req.body as PixWebhookPayload);
  } catch (err) {
    console.error('[sicoob/webhook]', err);
  }
  // Sempre 200 — evita reentrega agressiva do PSP mesmo em caso de erro de processamento.
  res.status(200).json({ received: true });
});

/** Credenciais mascaradas (admin — só quem tem vínculo com o tenant). */
router.get('/integration', requireAdminAuth, requireTenantAccess, async (req, res) => {
  const tenantId = resolveTenantId(req);
  const doc = await readSicoobIntegrationDoc(tenantId);
  const cfg = await getSicoobConfigEffective(tenantId);
  res.json(
    buildIntegrationPublic(doc, {
      environment: cfg.env,
      enabled: cfg.enabled,
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      certificateBase64: cfg.certificateBase64,
      pixKey: cfg.pixKey,
      webhookToken: cfg.webhookToken,
      numeroCliente: cfg.numeroCliente || null,
      numeroContaCorrente: cfg.numeroContaCorrente || null,
      codigoModalidade: cfg.codigoModalidade || null,
    }),
  );
});

/** Salva credenciais (admin — só quem tem vínculo com o tenant). Certificado como base64 (.pfx). */
router.put('/integration', requireAdminAuth, requireTenantAccess, async (req, res) => {
  const tenantId = resolveTenantId(req);
  const admin = (req as typeof req & { admin?: { uid: string } }).admin;
  const patch = req.body as SicoobIntegrationPatch;

  try {
    await writeSicoobIntegrationDoc(tenantId, { ...patch, updatedBy: admin?.uid });
    clearSicoobDispatcherCache();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao salvar credenciais.' });
  }
});

router.delete('/integration/:field', requireAdminAuth, requireTenantAccess, async (req, res) => {
  const tenantId = resolveTenantId(req);
  const admin = (req as typeof req & { admin?: { uid: string } }).admin;
  const field = req.params.field as 'clientSecret' | 'certificateBase64' | 'certificatePassphrase' | 'webhookToken';
  try {
    await clearSicoobIntegrationSecret(tenantId, field, admin?.uid);
    clearSicoobDispatcherCache();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao remover credencial.' });
  }
});

/** Testa a conexão (token OAuth2 via mTLS) sem emitir cobrança real. */
router.post('/integration/test', requireAdminAuth, requireTenantAccess, async (req, res) => {
  const cfg = await getSicoobConfigEffective(resolveTenantId(req));
  if (!cfg.enabled) {
    res.status(503).json({ ok: false, error: 'Sicoob não configurado.' });
    return;
  }
  try {
    await getSicoobAccessToken(cfg);
    res.json({ ok: true, environment: cfg.env });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha ao conectar ao Sicoob.';
    if (err instanceof SicoobApiError) {
      console.error('[sicoob/integration/test]', err.status, err.body);
      res.status(502).json({ ok: false, error: msg, details: err.body });
      return;
    }
    res.status(502).json({ ok: false, error: msg });
  }
});

export default router;
