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
import { toConsultationSummary } from '../lib/spc/consultation-api.js';
import {
  getConsultation,
  listConsultations,
  reportConsultations,
  type ListSpcConsultationsFilters,
  type ReportSpcConsultationsFilters,
} from '../lib/spc/consultations-repository.js';
import {
  buildConsultationDetailResponse,
  executeBalconyConsultation,
  executeConsultationBodySchema,
  ExecuteConsultationError,
} from '../lib/spc/execute-consultation.js';
import {
  cancelConsultationPayment,
  ConsultationPaymentError,
  courtesyConsultation,
  payConsultation,
  payConsultationBodySchema,
} from '../lib/spc/consultation-payment.js';
import { createSpcPixCharge, SpcPixPaymentError } from '../lib/spc/pix-payment.js';
import {
  balconyProductCreateSchema,
  balconyProductPatchSchema,
  createBalconyProduct,
  listBalconyProducts,
  SPC_SALE_BELOW_COST,
  updateBalconyProduct,
  zodErrorMessage,
} from '../lib/spc/balcony-products-store.js';
import type { SpcPaymentMethod, SpcPaymentStatus } from '../lib/spc/types.js';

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

function operatorUserId(req: Request): string | null {
  const admin = (req as typeof req & { admin?: AdminAuthInfo }).admin;
  return admin?.uid ?? null;
}

function parseListConsultationFilters(req: Request): ListSpcConsultationsFilters | { error: string } {
  const filters: ListSpcConsultationsFilters = {};

  const paymentStatus = req.query.paymentStatus;
  if (typeof paymentStatus === 'string' && paymentStatus.trim()) {
    const allowed: SpcPaymentStatus[] = ['pendente', 'pago', 'cortesia', 'cancelada'];
    if (!allowed.includes(paymentStatus as SpcPaymentStatus)) {
      return { error: 'paymentStatus inválido.' };
    }
    filters.paymentStatus = paymentStatus as SpcPaymentStatus;
  }

  if (typeof req.query.operatorUserId === 'string' && req.query.operatorUserId.trim()) {
    filters.operatorUserId = req.query.operatorUserId.trim();
  }
  if (typeof req.query.productCode === 'string' && req.query.productCode.trim()) {
    filters.productCode = req.query.productCode.trim();
  }
  if (typeof req.query.createdFrom === 'string' && req.query.createdFrom.trim()) {
    const d = new Date(req.query.createdFrom.trim());
    if (Number.isNaN(d.getTime())) return { error: 'createdFrom inválido.' };
    filters.createdFrom = d;
  }
  if (typeof req.query.createdTo === 'string' && req.query.createdTo.trim()) {
    const d = new Date(req.query.createdTo.trim());
    if (Number.isNaN(d.getTime())) return { error: 'createdTo inválido.' };
    filters.createdTo = d;
  }
  if (typeof req.query.take === 'string' && req.query.take.trim()) {
    const n = Number.parseInt(req.query.take.trim(), 10);
    if (!Number.isFinite(n) || n < 1 || n > 200) {
      return { error: 'take deve ser entre 1 e 200.' };
    }
    filters.take = n;
  }

  return filters;
}

function parseReportConsultationFilters(
  req: Request,
): ReportSpcConsultationsFilters | { error: string } {
  const fromRaw = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const toRaw = typeof req.query.to === 'string' ? req.query.to.trim() : '';
  if (!fromRaw || !toRaw) {
    return { error: 'from e to são obrigatórios (ISO 8601).' };
  }
  const from = new Date(fromRaw);
  const to = new Date(toRaw);
  if (Number.isNaN(from.getTime())) return { error: 'from inválido.' };
  if (Number.isNaN(to.getTime())) return { error: 'to inválido.' };
  if (from.getTime() > to.getTime()) {
    return { error: 'from deve ser anterior ou igual a to.' };
  }

  const filters: ReportSpcConsultationsFilters = { from, to };

  const paymentStatus = req.query.paymentStatus;
  if (typeof paymentStatus === 'string' && paymentStatus.trim()) {
    const allowed: SpcPaymentStatus[] = ['pendente', 'pago', 'cortesia', 'cancelada'];
    if (!allowed.includes(paymentStatus as SpcPaymentStatus)) {
      return { error: 'paymentStatus inválido.' };
    }
    filters.paymentStatus = paymentStatus as SpcPaymentStatus;
  }

  const paymentMethod = req.query.paymentMethod;
  if (typeof paymentMethod === 'string' && paymentMethod.trim()) {
    const allowed: SpcPaymentMethod[] = ['pix', 'dinheiro', 'cartao_maquina'];
    if (!allowed.includes(paymentMethod as SpcPaymentMethod)) {
      return { error: 'paymentMethod inválido.' };
    }
    filters.paymentMethod = paymentMethod as SpcPaymentMethod;
  }

  if (typeof req.query.operatorUserId === 'string' && req.query.operatorUserId.trim()) {
    filters.operatorUserId = req.query.operatorUserId.trim();
  }
  if (typeof req.query.productCode === 'string' && req.query.productCode.trim()) {
    filters.productCode = req.query.productCode.trim();
  }

  return filters;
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
router.post('/consultations', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const operatorId = operatorUserId(req);
  if (!operatorId) {
    res.status(401).json({ error: 'Operador não identificado.' });
    return;
  }

  const parsed = executeConsultationBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorMessage(parsed.error) });
    return;
  }

  try {
    const payload = await executeBalconyConsultation({
      tenantId,
      operatorUserId: operatorId,
      body: parsed.data,
    });
    res.status(201).json(payload);
  } catch (err) {
    if (err instanceof ExecuteConsultationError) {
      res.status(err.httpStatus).json({ error: err.message, code: err.code });
      return;
    }
    const message = err instanceof Error ? err.message : 'Erro ao executar consulta SPC';
    if (message === 'FIREBASE_ADMIN_NOT_CONFIGURED') {
      res.status(503).json({ error: message });
      return;
    }
    res.status(500).json({ error: message });
  }
});

router.get('/consultations', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const parsedFilters = parseListConsultationFilters(req);
  if ('error' in parsedFilters) {
    res.status(400).json({ error: parsedFilters.error });
    return;
  }

  try {
    const records = await listConsultations(tenantId, parsedFilters);
    res.json({ consultations: records.map(toConsultationSummary) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao listar consultas SPC';
    res.status(500).json({ error: message });
  }
});

router.get('/reports/consultations', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const parsedFilters = parseReportConsultationFilters(req);
  if ('error' in parsedFilters) {
    res.status(400).json({ error: parsedFilters.error });
    return;
  }

  try {
    const { items, totals } = await reportConsultations(tenantId, parsedFilters);
    res.json({ items: items.map(toConsultationSummary), totals });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao gerar relatório de consultas SPC';
    res.status(500).json({ error: message });
  }
});

router.post('/consultations/:id/pix', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    res.status(400).json({ error: 'id é obrigatório' });
    return;
  }

  try {
    const pix = await createSpcPixCharge(tenantId, id);
    res.json({ pix });
  } catch (err) {
    if (err instanceof SpcPixPaymentError) {
      res.status(err.httpStatus).json({ error: err.message, code: err.code });
      return;
    }
    const message = err instanceof Error ? err.message : 'Erro ao gerar cobrança PIX';
    res.status(500).json({ error: message });
  }
});

router.post('/consultations/:id/pay', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    res.status(400).json({ error: 'id é obrigatório' });
    return;
  }

  const parsed = payConsultationBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorMessage(parsed.error) });
    return;
  }

  try {
    const consultation = await payConsultation({
      tenantId,
      consultationId: id,
      body: parsed.data,
    });
    res.json({ consultation });
  } catch (err) {
    if (err instanceof ConsultationPaymentError) {
      res.status(err.httpStatus).json({ error: err.message, code: err.code });
      return;
    }
    const message = err instanceof Error ? err.message : 'Erro ao registrar pagamento';
    const status = message.includes('Firebase Admin') ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

router.post('/consultations/:id/courtesy', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    res.status(400).json({ error: 'id é obrigatório' });
    return;
  }

  try {
    const consultation = await courtesyConsultation({ tenantId, consultationId: id });
    res.json({ consultation });
  } catch (err) {
    if (err instanceof ConsultationPaymentError) {
      res.status(err.httpStatus).json({ error: err.message, code: err.code });
      return;
    }
    const message = err instanceof Error ? err.message : 'Erro ao registrar cortesia';
    res.status(500).json({ error: message });
  }
});

router.post('/consultations/:id/cancel', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    res.status(400).json({ error: 'id é obrigatório' });
    return;
  }

  try {
    const consultation = await cancelConsultationPayment({ tenantId, consultationId: id });
    res.json({ consultation });
  } catch (err) {
    if (err instanceof ConsultationPaymentError) {
      res.status(err.httpStatus).json({ error: err.message, code: err.code });
      return;
    }
    const message = err instanceof Error ? err.message : 'Erro ao cancelar consulta';
    res.status(500).json({ error: message });
  }
});

router.get('/consultations/:id', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    res.status(400).json({ error: 'id é obrigatório' });
    return;
  }

  try {
    const record = await getConsultation(tenantId, id);
    if (!record) {
      res.status(404).json({ error: 'Consulta não encontrada.' });
      return;
    }
    res.json(buildConsultationDetailResponse(record));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao buscar consulta SPC';
    res.status(500).json({ error: message });
  }
});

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