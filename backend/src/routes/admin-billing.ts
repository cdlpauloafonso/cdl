import { Router } from 'express';
import { requireAdminAuth } from '../lib/admin-auth.js';
import { getAdminFirestore } from '../lib/firebase-admin.js';
import { resolveTenantId } from '../lib/tenant.js';
import { getAssociadoById } from '../modules/associates/repository.js';
import {
  createMembership,
  getMembershipById,
  listMemberships,
  updateMembership,
} from '../modules/billing/membership-repository.js';
import {
  currentBillingPeriod,
  generateMonthlyInvoices,
  getInvoiceById,
  listInvoices,
  markInvoiceOverdue,
  markInvoicePaidManual,
} from '../modules/billing/invoice-repository.js';
import { buildBillingPreview } from '../modules/billing/billing-preview.js';
import { buildAging } from '../modules/billing/aging.js';
import { createMembershipInvoiceCharge } from '../lib/asaas/membership-billing-payment.js';
import { createMembershipInvoiceChargeSicoob } from '../lib/sicoob/membership-billing-payment.js';
import { SicoobApiError } from '../lib/sicoob/client.js';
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

  try {
    const invoices = await listInvoices(tenantId, {
      status,
      associateId,
      billingPeriod,
      membershipId,
    });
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
    const invoice = await markInvoicePaidManual({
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

/** Prévia de faturamento da competência (O3). */
router.get('/preview', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const billingPeriod = String(req.query.billingPeriod ?? '').trim() || currentBillingPeriod();

  try {
    const preview = await buildBillingPreview(tenantId, billingPeriod);
    res.json({ tenantId, preview });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao montar prévia.';
    const status = msg.includes('Competência inválida') ? 400 : 500;
    if (status === 500) console.error('[admin-billing] preview', err);
    res.status(status).json({ error: msg });
  }
});

/** Inadimplência agregada por associado (O8). */
router.get('/aging', async (req, res) => {
  if (!requireDb(res)) return;
  const tenantId = resolveTenantId(req);
  const asOf = String(req.query.asOf ?? '').trim() || undefined;

  try {
    const aging = await buildAging(tenantId, asOf);
    res.json({ tenantId, aging });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao montar aging.';
    const status = msg.includes('Data inválida') ? 400 : 500;
    if (status === 500) console.error('[admin-billing] aging', err);
    res.status(status).json({ error: msg });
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

/** @deprecated Use /api/admin/finance/reconciliations — alias legado (Etapa 15). */
router.use('/reconciliations', createReconciliationRouter());

export default router;
