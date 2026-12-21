import { Router } from 'express';
import { requireAdminAuth } from '../lib/admin-auth.js';
import { getAdminFirestore } from '../lib/firebase-admin.js';
import { resolveTenantId } from '../lib/tenant.js';
import { getAssociadoById, getAssociadosByIds, listAssociadosByTenant } from '../modules/associates/repository.js';
import {
  createMembership,
  getMembershipById,
  listMemberships,
  updateMembership,
} from '../modules/billing/membership-repository.js';
import { cancelOpenInvoice } from '../modules/billing/cancel-invoice.js';
import { markInvoicePaidAndWriteOffCharges } from '../modules/billing/mark-paid-invoice.js';
import {
  currentBillingPeriod,
  generateMonthlyInvoices,
  getInvoiceById,
  listInvoices,
  markInvoiceOverdue,
} from '../modules/billing/invoice-repository.js';
import { buildBillingPreview } from '../modules/billing/billing-preview.js';
import { buildAging } from '../modules/billing/aging.js';
import { createMembershipInvoiceCharge } from '../lib/asaas/membership-billing-payment.js';
import { createMembershipInvoiceChargeSicoob } from '../lib/sicoob/membership-billing-payment.js';
import { SicoobApiError } from '../lib/sicoob/client.js';
import { verifyOpenSicoobInvoice } from '../lib/sicoob/boleto-settlement.js';
import {
  enqueueInvoiceWhatsApp,
  getInvoiceBoletoPdf,
  sendInvoiceNoticeEmails,
  sendInvoiceWhatsApp,
  type BoletoNotifyScope,
  type NoticeSelection,
} from '../modules/billing/boleto-delivery.js';
import { isIsoDate } from '../modules/billing/notice-selection.js';
import { isBillingPeriod, matchesAssociateSearch } from '../modules/billing/associate-search.js';
import { associateCobrancaUrl } from '../modules/billing/associate-cobrancas.js';
import { getCollectionRule, saveCollectionRule } from '../modules/collections/collection-rule-repository.js';
import { listTimelineForInvoice } from '../modules/collections/timeline-repository.js';
import { runCollectionScheduler } from '../modules/collections/scheduler.js';
import { createReconciliationRouter } from './finance/reconciliation-routes.js';
import type { MembershipInvoiceStatus, MembershipStatus, PaymentProvider } from '../modules/billing/types.js';

const router = Router();

router.use(requireAdminAuth);

function requireDb(res: import('express').Response) {
  const db = getAdminFirestore();
  if (!db) {
    res.status(503).json({ error: 'Firebase Admin não configurado no servidor.' });
    return null;
  }
  return db;
}

function getAdmin(req: import('express').Request) {
  return (req as import('express').Request & { admin?: { uid: string; email?: string } }).admin;
}

/** Lista faturas de mensalidade. */
router.get('/invoices', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const status = req.query.status as MembershipInvoiceStatus | undefined;
  const associateId = String(req.query.associateId ?? '').trim() || undefined;
  const billingPeriod = String(req.query.billingPeriod ?? '').trim() || undefined;
  const membershipId = String(req.query.membershipId ?? '').trim() || undefined;
  const dueFrom = String(req.query.dueFrom ?? '').trim() || undefined;
  const dueTo = String(req.query.dueTo ?? '').trim() || undefined;
  const search = String(req.query.search ?? '').trim() || undefined;
  if ((dueFrom && !isIsoDate(dueFrom)) || (dueTo && !isIsoDate(dueTo))) {
    res.status(400).json({ error: 'Período inválido (use YYYY-MM-DD).' });
    return;
  }
  if (billingPeriod && !isBillingPeriod(billingPeriod)) {
    res.status(400).json({ error: 'Competência inválida (use YYYY-MM).' });
    return;
  }

  try {
    const listed = await listInvoices(tenantId, {
      status,
      associateId,
      billingPeriod,
      membershipId,
      dueFrom,
      dueTo,
    });
    const associados =
      listed.length === 0
        ? []
        : search
          ? await listAssociadosByTenant(tenantId)
          : await getAssociadosByIds(
              tenantId,
              listed.map((invoice) => invoice.associateId),
            );
    const byId = new Map(associados.map((associate) => [associate.id, associate]));
    const invoices = listed
      .filter((invoice) => {
        const associate = byId.get(invoice.associateId);
        return matchesAssociateSearch(search, {
          names: [
            invoice.associateName,
            associate?.nome,
            associate?.empresa,
            associate?.razao_social,
            associate?.nome_fantasia,
          ],
          cnpj: associate?.cnpj,
        });
      })
      .map((invoice) => ({
        ...invoice,
        associateCnpj: byId.get(invoice.associateId)?.cnpj || undefined,
      }));
    res.json({ tenantId, invoices, total: invoices.length });
  } catch (err) {
    console.error('[admin-billing] list invoices', err);
    res.status(500).json({ error: 'Erro ao listar faturas.' });
  }
});

/** Detalhe da fatura. */
router.get('/invoices/:invoiceId', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  if (!invoiceId) {
    res.status(400).json({ error: 'ID da fatura inválido.' });
    return;
  }
  try {
    const invoice = await getInvoiceById(tenantId, invoiceId);
    if (!invoice) {
      res.status(404).json({ error: 'Fatura não encontrada.' });
      return;
    }
    res.json({ tenantId, invoice });
  } catch (err) {
    console.error('[admin-billing] get invoice', invoiceId, err);
    res.status(500).json({ error: 'Erro ao carregar fatura.' });
  }
});

/** Emite cobrança (Pix ou boleto) para fatura — Sicoob é o gateway principal; Asaas segue disponível. */
router.post('/invoices/:invoiceId/charge', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  const method = String(req.body?.method ?? 'pix').trim() as 'pix' | 'boleto';
  const provider = String(req.body?.provider ?? 'asaas').trim() as PaymentProvider;

  if (!invoiceId) {
    res.status(400).json({ error: 'ID da fatura inválido.' });
    return;
  }
  if (method !== 'pix' && method !== 'boleto') {
    res.status(400).json({ error: 'method deve ser pix ou boleto.' });
    return;
  }
  if (provider !== 'asaas' && provider !== 'sicoob') {
    res.status(400).json({ error: 'provider deve ser asaas ou sicoob.' });
    return;
  }

  try {
    const result =
      provider === 'sicoob'
        ? await createMembershipInvoiceChargeSicoob(tenantId, invoiceId, method)
        : await createMembershipInvoiceCharge(tenantId, invoiceId, method);
    res.json({ ok: true, provider, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao emitir cobrança.';
    const status =
      msg === 'Fatura não encontrada' ||
      msg === 'Fatura não encontrada.' ||
      msg === 'Associado não encontrado' ||
      msg === 'Associado não encontrado.'
        ? 404
        : msg === 'ASAAS_NOT_CONFIGURED' ||
            msg === 'ASAAS_PAYMENT_INCOMPLETE' ||
            msg === 'SICOOB_NOT_CONFIGURED' ||
            msg === 'SICOOB_PIX_KEY_NOT_CONFIGURED' ||
            msg === 'SICOOB_BOLETO_ACCOUNT_NOT_CONFIGURED'
          ? 503
          : msg === 'CUSTOMER_DOCUMENT_REQUIRED'
            ? 400
            : err instanceof SicoobApiError
              ? 502
              : 502;
    res.status(status).json({ error: msg });
  }
});

function deliveryErrorStatus(err: unknown): { status: number; error: string } {
  const error = err instanceof Error ? err.message : 'Erro ao preparar o boleto.';
  if (error === 'Fatura não encontrada.' || error === 'Associado não encontrado.') return { status: 404, error };
  if (error === 'SICOOB_NOT_CONFIGURED' || error === 'SICOOB_BOLETO_ACCOUNT_NOT_CONFIGURED') {
    return { status: 503, error };
  }
  if (err instanceof SicoobApiError) return { status: 422, error };
  return { status: 422, error };
}

function parseNotifyScope(value: unknown): BoletoNotifyScope {
  if (value === 'upcoming' || value === 'both' || value === 'overdue' || value === 'open') return value;
  return 'overdue';
}

function parseIdList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function parseNoticeSelection(body: Record<string, unknown> | undefined): NoticeSelection | { error: string } {
  const dueFrom = String(body?.dueFrom ?? '').trim() || undefined;
  const dueTo = String(body?.dueTo ?? '').trim() || undefined;
  if ((dueFrom && !isIsoDate(dueFrom)) || (dueTo && !isIsoDate(dueTo))) {
    return { error: 'Período inválido (use YYYY-MM-DD).' };
  }
  const billingPeriod = String(body?.billingPeriod ?? '').trim() || undefined;
  if (billingPeriod && !isBillingPeriod(billingPeriod)) {
    return { error: 'Competência inválida (use YYYY-MM).' };
  }
  return {
    scope: parseNotifyScope(body?.scope),
    upcomingDays: Math.min(90, Math.max(1, Number(body?.upcomingDays) || 7)),
    dueFrom,
    dueTo,
    billingPeriod,
    invoiceIds: parseIdList(body?.invoiceIds),
    associateIds: parseIdList(body?.associateIds),
  };
}

/** PDF oficial do boleto (segunda via Sicoob) para imprimir. */
router.get('/invoices/:invoiceId/boleto-pdf', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  try {
    const result = await getInvoiceBoletoPdf(tenantId, invoiceId);
    res.json(result);
  } catch (err) {
    const mapped = deliveryErrorStatus(err);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

/** Envia um título pelo WhatsApp (ComunicaChat). */
router.post('/invoices/:invoiceId/send-whatsapp', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  try {
    await sendInvoiceWhatsApp(tenantId, invoiceId);
    res.json({ ok: true });
  } catch (err) {
    const mapped = deliveryErrorStatus(err);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

/** E-mail das cobranças vencidas e/ou a vencer, agrupadas por associado. */
router.post('/invoices/notify-email', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const selection = parseNoticeSelection(req.body as Record<string, unknown> | undefined);
  if ('error' in selection) {
    res.status(400).json(selection);
    return;
  }
  try {
    const result = await sendInvoiceNoticeEmails(tenantId, selection);
    res.json(result);
  } catch (err) {
    const mapped = deliveryErrorStatus(err);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

/** Coloca os títulos filtrados na fila de WhatsApp já usada pelo ComunicaChat. */
router.post('/invoices/notify-whatsapp', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const admin = getAdmin(req);
  const selection = parseNoticeSelection(req.body as Record<string, unknown> | undefined);
  if ('error' in selection) {
    res.status(400).json(selection);
    return;
  }
  try {
    const result = await enqueueInvoiceWhatsApp(tenantId, selection, admin?.email ?? admin?.uid ?? 'admin');
    res.json(result);
  } catch (err) {
    const mapped = deliveryErrorStatus(err);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

/** Consulta o boleto no Sicoob e quita se já estiver liquidado. */
router.post('/invoices/:invoiceId/verify-payment', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  if (!invoiceId) {
    res.status(400).json({ error: 'ID da fatura inválido.' });
    return;
  }

  try {
    const result = await verifyOpenSicoobInvoice(tenantId, invoiceId);
    res.json({ ok: true, ...result });
  } catch (err) {
    const mapped = deliveryErrorStatus(err);
    const msg = err instanceof Error ? err.message : mapped.error;
    const status = msg.includes('não encontrada') ? 404 : mapped.status;
    res.status(status).json({ error: msg });
  }
});

/** Cancela título em aberto ou vencido e baixa o boleto no Sicoob. */
router.post('/invoices/:invoiceId/cancel', async (req, res) => {
  if (!requireDb(res)) return;
  const admin = getAdmin(req);
  if (!admin?.uid) {
    res.status(401).json({ error: 'Administrador não identificado.' });
    return;
  }

  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  if (!invoiceId) {
    res.status(400).json({ error: 'ID da fatura inválido.' });
    return;
  }

  try {
    const invoice = await cancelOpenInvoice({
      tenantId,
      invoiceId,
      userId: admin.uid,
      userEmail: admin.email,
    });
    res.json({ ok: true, invoice });
  } catch (err) {
    const mapped = deliveryErrorStatus(err);
    const msg = err instanceof Error ? err.message : mapped.error;
    const status = msg.includes('não encontrada') ? 404 : mapped.status;
    res.status(status).json({ error: msg });
  }
});

/** Baixa manual com auditoria. */
router.post('/invoices/:invoiceId/mark-paid', async (req, res) => {
  if (!requireDb(res)) return;
  const admin = getAdmin(req);
  if (!admin?.uid) {
    res.status(401).json({ error: 'Administrador não identificado.' });
    return;
  }

  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  const body = req.body as { paidAt?: string; reason?: string } | undefined;
  const paidAt = body?.paidAt?.trim() || new Date().toISOString().slice(0, 10);
  const reason = body?.reason?.trim() || '';

  if (!invoiceId) {
    res.status(400).json({ error: 'ID da fatura inválido.' });
    return;
  }

  try {
    const invoice = await markInvoicePaidAndWriteOffCharges({
      tenantId,
      invoiceId,
      paidAt,
      userId: admin.uid,
      userEmail: admin.email,
      reason,
    });
    res.json({ ok: true, invoice });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao quitar fatura.';
    const status = msg.includes('não encontrada') ? 404 : 400;
    res.status(status).json({ error: msg });
  }
});

/** Lista vínculos associado ↔ plano. */
router.get('/memberships', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const associateId = String(req.query.associateId ?? '').trim() || undefined;
  const status = req.query.status as MembershipStatus | undefined;

  try {
    const memberships = await listMemberships(tenantId, { associateId, status });
    res.json({ tenantId, memberships, total: memberships.length });
  } catch (err) {
    console.error('[admin-billing] list memberships', err);
    res.status(500).json({ error: 'Erro ao listar mensalidades.' });
  }
});

/** Cria vínculo associado ↔ plano. */
router.post('/memberships', async (req, res) => {
  if (!requireDb(res)) return;
  const admin = getAdmin(req);
  const tenantId = resolveTenantId(req);
  const body = req.body as {
    associateId?: string;
    planId?: string;
    startedAt?: string;
    amountCents?: number;
    status?: MembershipStatus;
  };

  const associateId = body?.associateId?.trim();
  const planId = body?.planId?.trim();
  if (!associateId || !planId) {
    res.status(400).json({ error: 'associateId e planId são obrigatórios.' });
    return;
  }

  try {
    const membership = await createMembership({
      tenantId,
      associateId,
      planId,
      amountCents: Number(body.amountCents) || 0,
      startedAt: body.startedAt?.trim() || new Date().toISOString().slice(0, 10),
      status: body.status,
      createdBy: admin?.uid,
    });
    res.status(201).json({ ok: true, membership });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao criar mensalidade.';
    res.status(400).json({ error: msg });
  }
});

/** Atualiza status/vigência da mensalidade. */
router.patch('/memberships/:membershipId', async (req, res) => {
  if (!requireDb(res)) return;
  const admin = getAdmin(req);
  const tenantId = resolveTenantId(req);
  const membershipId = String(req.params.membershipId ?? '').trim();
  const body = req.body as Partial<{
    status: MembershipStatus;
    endedAt: string | null;
    nextBillingPeriod: string;
  }>;

  if (!membershipId) {
    res.status(400).json({ error: 'ID da mensalidade inválido.' });
    return;
  }

  try {
    const membership = await updateMembership(
      tenantId,
      membershipId,
      {
        status: body.status,
        endedAt: body.endedAt,
        nextBillingPeriod: body.nextBillingPeriod,
      },
      admin?.uid,
    );
    res.json({ ok: true, membership });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao atualizar mensalidade.';
    res.status(400).json({ error: msg });
  }
});

/** Histórico financeiro do associado. */
router.get('/associates/:associateId/cobrancas-link', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const associateId = String(req.params.associateId ?? '').trim();
  if (!associateId) {
    res.status(400).json({ error: 'Associado inválido.' });
    return;
  }
  res.json({ url: associateCobrancaUrl(tenantId, associateId) });
});

router.get('/associates/:associateId/financeiro', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const associateId = String(req.params.associateId ?? '').trim();
  if (!associateId) {
    res.status(400).json({ error: 'ID do associado inválido.' });
    return;
  }

  try {
    const associado = await getAssociadoById(tenantId, associateId);
    if (!associado) {
      res.status(404).json({ error: 'Associado não encontrado.' });
      return;
    }
    const memberships = await listMemberships(tenantId, { associateId });
    const invoices = await listInvoices(tenantId, { associateId });
    res.json({ tenantId, associado, memberships, invoices });
  } catch (err) {
    console.error('[admin-billing] financeiro', associateId, err);
    res.status(500).json({ error: 'Erro ao carregar histórico financeiro.' });
  }
});

/** Gera faturas do mês (job manual via API). */
router.post('/jobs/generate-invoices', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const body = req.body as { billingPeriod?: string; membershipIds?: string[] } | undefined;
  const billingPeriod = body?.billingPeriod?.trim() || currentBillingPeriod();

  try {
    await markInvoiceOverdue(tenantId);
    const result = await generateMonthlyInvoices(tenantId, billingPeriod, body?.membershipIds);
    res.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao gerar faturas.';
    res.status(400).json({ error: msg });
  }
});

/** Régua de cobrança (Fase D) — lembretes por e-mail. */
router.post('/jobs/run-collections', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const runDate = String(req.body?.runDate ?? '').trim() || undefined;

  try {
    const result = await runCollectionScheduler(tenantId, runDate);
    res.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao executar régua.';
    res.status(500).json({ error: msg });
  }
});

/** Configuração da régua de cobrança. */
router.get('/collections/rule', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  try {
    const rule = await getCollectionRule(tenantId);
    res.json({ tenantId, rule });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar régua.' });
  }
});

router.put('/collections/rule', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const body = req.body as {
    name?: string;
    enabled?: boolean;
    maxMessagesPerDay?: number;
    milestones?: import('../modules/collections/types.js').CollectionMilestone[];
  };

  try {
    const rule = await saveCollectionRule(tenantId, body);
    res.json({ ok: true, rule });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao salvar régua.' });
  }
});

/** Histórico de lembretes de uma fatura. */
router.get('/invoices/:invoiceId/collections-timeline', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  if (!invoiceId) {
    res.status(400).json({ error: 'ID da fatura inválido.' });
    return;
  }

  try {
    const invoice = await getInvoiceById(tenantId, invoiceId);
    if (!invoice) {
      res.status(404).json({ error: 'Fatura não encontrada.' });
      return;
    }
    const timeline = await listTimelineForInvoice(tenantId, invoiceId);
    res.json({ tenantId, invoiceId, timeline });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar histórico.' });
  }
});

/** Prévia da competência (O3) — contagens por bucket antes/depois de gerar. */
router.get('/preview', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const billingPeriod = String(req.query.billingPeriod ?? '').trim() || currentBillingPeriod();
  try {
    const preview = await buildBillingPreview(tenantId, billingPeriod);
    res.json({ tenantId, preview });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao montar prévia.';
    const status = /inválid|YYYY-MM/i.test(msg) ? 400 : 500;
    if (status === 500) console.error('[admin-billing] preview', err);
    res.status(status).json({ error: msg });
  }
});

/** Aging / inadimplência (O8). */
router.get('/aging', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const asOf = String(req.query.asOf ?? '').trim() || undefined;
  const dueFrom = String(req.query.dueFrom ?? '').trim() || undefined;
  const dueTo = String(req.query.dueTo ?? '').trim() || undefined;
  const scope = parseNotifyScope(req.query.scope ?? 'open');
  const billingPeriod = String(req.query.billingPeriod ?? '').trim() || undefined;
  const search = String(req.query.search ?? '').trim() || undefined;
  if ((dueFrom && !isIsoDate(dueFrom)) || (dueTo && !isIsoDate(dueTo))) {
    res.status(400).json({ error: 'Período inválido (use YYYY-MM-DD).' });
    return;
  }
  if (billingPeriod && !isBillingPeriod(billingPeriod)) {
    res.status(400).json({ error: 'Competência inválida (use YYYY-MM).' });
    return;
  }
  try {
    const aging = await buildAging(tenantId, asOf, { dueFrom, dueTo, scope, billingPeriod, search });
    res.json({ tenantId, aging });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao montar aging.';
    const status = /inválid|YYYY-MM-DD/i.test(msg) ? 400 : 500;
    if (status === 500) console.error('[admin-billing] aging', err);
    res.status(status).json({ error: msg });
  }
});

/** @deprecated Use /api/admin/finance/reconciliations — alias legado (Etapa 15). */
router.use('/reconciliations', createReconciliationRouter());

export default router;
