import { Router, type NextFunction, type Request, type Response } from 'express';
import { requireAdminAuth, type AdminAuthInfo } from '../lib/admin-auth.js';
import { requireTenantAccess } from '../lib/tenant-access.js';
import { resolveTenantId } from '../lib/tenant.js';
import { isTenantIntegrationModuleEnabled } from '../lib/integrations/tenant-module-store.js';
import {
  buildSpcIntegrationPublic,
  clearSpcIntegrationPassword,
  envFallbackForSpc,
  getSpcRuntimeConfig,
  readSpcIntegrationDoc,
  writeSpcIntegrationDoc,
  type SpcIntegrationPatch,
} from '../lib/spc/integration-store.js';
import { runSpcConsulta, SpcApiError, type SpcConsultaRequestBody } from '../lib/spc/client.js';
import {
  balconyProductCreateSchema,
  balconyProductPatchSchema,
  createBalconyProduct,
  listBalconyProducts,
  SPC_SALE_BELOW_COST,
  updateBalconyProduct,
  zodErrorMessage,
} from '../lib/spc/balcony-products-store.js';

const router = Router();

router.use(requireAdminAuth, requireTenantAccess);

async function requireSpcModuleLicensed(req: Request, res: Response, next: NextFunction): Promise<void> {
  const tenantId = resolveTenantId(req);
  const platformEnabled = await isTenantIntegrationModuleEnabled(tenantId, 'spc');
  if (!platformEnabled) {
    res.status(403).json({
      error: 'Módulo SPC não liberado para sua instituição. Contate o superadmin da plataforma.',
    });
    return;
  }
  next();
}

router.use(requireSpcModuleLicensed);

function adminUpdatedBy(req: Request): string | null {
  const admin = (req as typeof req & { admin?: AdminAuthInfo }).admin;
  return admin?.email ?? admin?.uid ?? null;
}

function normalizeDocumentDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function consumerTypeFromDocument(digits: string): 'F' | 'J' | null {
  if (digits.length === 11) return 'F';
  if (digits.length === 14) return 'J';
  return null;
}

router.get('/config', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const doc = await readSpcIntegrationDoc(tenantId).catch(() => null);
  res.json(buildSpcIntegrationPublic(doc, envFallbackForSpc()));
});

router.get('/balcony-products', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const activeOnly =
    req.query.active === 'true' || req.query.active === '1' || req.query.active === 'yes';

  try {
    const products = await listBalconyProducts(tenantId, { activeOnly });
    res.json({ products });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao listar catálogo balcão';
    const status = message === 'FIREBASE_ADMIN_NOT_CONFIGURED' ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

router.post('/balcony-products', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const parsed = balconyProductCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorMessage(parsed.error) });
    return;
  }

  try {
    const product = await createBalconyProduct(tenantId, parsed.data);
    res.status(201).json({ product });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao criar produto balcão';
    const status = message === 'FIREBASE_ADMIN_NOT_CONFIGURED' ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

router.patch('/balcony-products/:id', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    res.status(400).json({ error: 'id é obrigatório' });
    return;
  }

  const parsed = balconyProductPatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorMessage(parsed.error) });
    return;
  }

  try {
    const product = await updateBalconyProduct(tenantId, id, parsed.data);
    res.json({ product });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao atualizar produto balcão';
    if (message === 'BALCONY_PRODUCT_NOT_FOUND') {
      res.status(404).json({ error: message });
      return;
    }
    if (message === SPC_SALE_BELOW_COST) {
      res.status(400).json({ error: message });
      return;
    }
    const status = message === 'FIREBASE_ADMIN_NOT_CONFIGURED' ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

router.put('/config', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const body = (req.body ?? {}) as Partial<SpcIntegrationPatch> & { clearPassword?: boolean };
  const updatedBy = adminUpdatedBy(req);

  try {
    const patch: SpcIntegrationPatch = {
      ...(body.environment === 'homolog' || body.environment === 'prod' ? { environment: body.environment } : {}),
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.username === 'string' ? { username: body.username } : {}),
      ...(typeof body.password === 'string' ? { password: body.password } : {}),
      ...(typeof body.stationCode === 'string' ? { stationCode: body.stationCode } : {}),
      ...(typeof body.operatorCode === 'string' ? { operatorCode: body.operatorCode } : {}),
      ...(updatedBy ? { updatedBy } : {}),
    };

    await writeSpcIntegrationDoc(tenantId, patch);
    if (body.clearPassword) {
      await clearSpcIntegrationPassword(tenantId, updatedBy ?? undefined);
    }

    const doc = await readSpcIntegrationDoc(tenantId);
    res.json(buildSpcIntegrationPublic(doc, envFallbackForSpc()));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao salvar configuração SPC';
    const status = message === 'FIREBASE_ADMIN_NOT_CONFIGURED' ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

/**
 * Dispara consulta real na SPC (pode ser cobrada). Body: productCode, document, codigoInsumoOpcional opcional.
 */
router.post('/config/test', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const runtime = await getSpcRuntimeConfig(tenantId);

  if (!runtime.username.trim() || !runtime.password.trim()) {
    res.status(400).json({
      ok: false,
      error: 'Credenciais SPC incompletas. Informe usuário e senha WebService antes do teste.',
    });
    return;
  }

  const rawBody = (req.body ?? {}) as {
    productCode?: unknown;
    codigoProduto?: unknown;
    document?: unknown;
    documentoConsumidor?: unknown;
    tipoConsumidor?: unknown;
    codigoInsumoOpcional?: unknown;
  };

  const productCodeRaw =
    typeof rawBody.productCode === 'string'
      ? rawBody.productCode
      : typeof rawBody.codigoProduto === 'string'
        ? rawBody.codigoProduto
        : '';
  const codigoProduto = productCodeRaw.trim();
  if (!codigoProduto) {
    res.status(400).json({ ok: false, error: 'productCode é obrigatório para o teste.' });
    return;
  }

  const documentRaw =
    typeof rawBody.document === 'string'
      ? rawBody.document
      : typeof rawBody.documentoConsumidor === 'string'
        ? rawBody.documentoConsumidor
        : '';
  const documentoConsumidor = normalizeDocumentDigits(documentRaw);
  if (!documentoConsumidor) {
    res.status(400).json({ ok: false, error: 'document é obrigatório para o teste.' });
    return;
  }

  let tipoConsumidor: 'F' | 'J' | null = null;
  if (rawBody.tipoConsumidor === 'F' || rawBody.tipoConsumidor === 'J') {
    tipoConsumidor = rawBody.tipoConsumidor;
  } else {
    tipoConsumidor = consumerTypeFromDocument(documentoConsumidor);
  }
  if (!tipoConsumidor) {
    res.status(400).json({
      ok: false,
      error: 'tipoConsumidor inválido ou documento com tamanho incorreto (use 11 ou 14 dígitos).',
    });
    return;
  }

  let codigoInsumoOpcional: number[] = [];
  if (Array.isArray(rawBody.codigoInsumoOpcional)) {
    codigoInsumoOpcional = rawBody.codigoInsumoOpcional.filter(
      (n): n is number => typeof n === 'number' && Number.isFinite(n)
    );
  }

  const consultaBody: SpcConsultaRequestBody = {
    codigoProduto,
    tipoConsumidor,
    documentoConsumidor,
    codigoInsumoOpcional,
  };

  try {
    const result = await runSpcConsulta(runtime, consultaBody);
    res.json({
      ok: true,
      environment: runtime.environment,
      warning: 'Teste pode consumir consulta cobrada na SPC.',
      result,
    });
  } catch (err) {
    if (err instanceof SpcApiError) {
      res.status(502).json({
        ok: false,
        environment: runtime.environment,
        error: err.message,
        details: err.bodySnippet,
      });
      return;
    }
    const message = err instanceof Error ? err.message : 'Falha ao contactar SPC Brasil';
    res.status(502).json({ ok: false, environment: runtime.environment, error: message });
  }
});

export default router;