import { Router } from 'express';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import { resolveTenantId } from '../../lib/tenant.js';
import {
  assignManualMatch,
  confirmReconciliationMatch,
  getReconciliationDetail,
  ignoreReconciliationLine,
  undoReconciliationLine,
  importParsedReconciliation,
  importReconciliationFile,
  listLinkOptions,
  listReconciliationBatches,
  registerCashEntryFromLine,
  rejectReconciliationMatch,
  rerunSuggestMatches,
} from '../../modules/reconciliation/reconciliation-service.js';
import { decodeOfxBuffer } from '../../modules/reconciliation/parsers/ofx-parser.js';
import { getSicoobConfigEffective } from '../../lib/sicoob/config.js';
import {
  fetchSicoobExtrato,
  fetchSicoobExtratoRange,
  parseSicoobExtratoPeriod,
  sicoobMonthFileName,
} from '../../lib/sicoob/extrato.js';
import { SicoobApiError } from '../../lib/sicoob/client.js';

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

/** Rotas de conciliação bancária — montar em `/reconciliations`. */
export function createReconciliationRouter(): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    try {
      const batches = await listReconciliationBatches(tenantId);
      res.json({ tenantId, batches, total: batches.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar conciliações.' });
    }
  });

  router.post('/import', async (req, res) => {
    if (!requireDb(res)) return;
    const admin = getAdmin(req);
    if (!admin?.uid) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }

    const tenantId = resolveTenantId(req);
    const body = req.body as {
      source?: 'ofx' | 'csv';
      fileName?: string;
      contentBase64?: string;
      content?: string;
      bankCode?: string;
      financeAccountId?: string;
    };

    const source = body.source;
    if (source !== 'ofx' && source !== 'csv') {
      res.status(400).json({ error: 'source deve ser ofx ou csv.' });
      return;
    }

    let content = body.content?.trim() ?? '';
    if (!content && body.contentBase64) {
      try {
        const buffer = Buffer.from(body.contentBase64, 'base64');
        content = source === 'ofx' ? decodeOfxBuffer(buffer) : buffer.toString('utf-8');
      } catch {
        res.status(400).json({ error: 'contentBase64 inválido.' });
        return;
      }
    }
    if (!content) {
      res.status(400).json({ error: 'Conteúdo do arquivo é obrigatório.' });
      return;
    }

    try {
      const result = await importReconciliationFile({
        tenantId,
        source,
        fileName: body.fileName?.trim() || `extrato.${source}`,
        content,
        bankCode: body.bankCode?.trim(),
        financeAccountId: body.financeAccountId?.trim() || '',
        importedBy: admin.uid,
      });
      res.status(201).json({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao importar extrato.';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/import-sicoob', async (req, res) => {
    if (!requireDb(res)) return;
    const admin = getAdmin(req);
    if (!admin?.uid) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }

    const tenantId = resolveTenantId(req);
    const dataInicio = String(req.body?.dataInicio ?? '').trim();
    const dataFim = String(req.body?.dataFim ?? '').trim();
    const mes = Number(req.body?.mes);
    const ano = Number(req.body?.ano);

    try {
      const config = await getSicoobConfigEffective(tenantId);
      if (!config.enabled) {
        res.status(400).json({ error: 'Integração Sicoob não está configurada.' });
        return;
      }

      let lines;
      let fileName: string;
      if (dataInicio || dataFim) {
        const extrato = await fetchSicoobExtratoRange(config, dataInicio || dataFim, dataFim || dataInicio);
        lines = extrato.lines;
        fileName = extrato.fileName;
      } else {
        parseSicoobExtratoPeriod(mes, ano);
        const extrato = await fetchSicoobExtrato(config, mes, ano);
        lines = extrato.lines;
        fileName = sicoobMonthFileName(mes, ano);
      }

      const result = await importParsedReconciliation({
        tenantId,
        source: 'api',
        fileName,
        bankCode: '756',
        financeAccountId: String(req.body?.financeAccountId ?? '').trim(),
        importedBy: admin.uid,
        lines,
      });
      res.status(result.reused ? 200 : 201).json({ ok: true, ...result });
    } catch (err) {
      const msg =
        err instanceof SicoobApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Erro ao buscar extrato Sicoob.';
      res.status(400).json({ error: msg });
    }
  });

  router.get('/:reconciliationId/link-options', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    if (!reconciliationId) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }

    try {
      const options = await listLinkOptions(tenantId, reconciliationId);
      res.json({ tenantId, ...options });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao listar opções de vínculo.';
      res.status(msg.includes('não encontrada') ? 404 : 500).json({ error: msg });
    }
  });

  router.get('/:reconciliationId', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    if (!reconciliationId) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }

    try {
      const detail = await getReconciliationDetail(tenantId, reconciliationId);
      if (!detail) {
        res.status(404).json({ error: 'Conciliação não encontrada.' });
        return;
      }
      res.json({ tenantId, ...detail });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar conciliação.' });
    }
  });

  router.post('/:reconciliationId/suggest-matches', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();

    try {
      const result = await rerunSuggestMatches(tenantId, reconciliationId);
      res.json({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sugerir matches.';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/:reconciliationId/lines/:lineId/match', async (req, res) => {
    if (!requireDb(res)) return;
    const admin = getAdmin(req);
    if (!admin?.uid) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }

    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    const lineId = String(req.params.lineId ?? '').trim();
    const invoiceId = String(req.body?.membershipInvoiceId ?? '').trim();
    const invoiceIds = Array.isArray(req.body?.membershipInvoiceIds)
      ? req.body.membershipInvoiceIds.map((id: unknown) => String(id ?? '').trim()).filter(Boolean)
      : [];
    const cashEntryId = String(req.body?.cashEntryId ?? '').trim();
    const financeTransactionId = String(req.body?.financeTransactionId ?? '').trim();
    const differenceReason = String(req.body?.differenceReason ?? '').trim();

    if (!invoiceId && invoiceIds.length === 0 && !cashEntryId && !financeTransactionId) {
      res.status(400).json({ error: 'Escolha uma fatura, um lançamento ou uma transação.' });
      return;
    }

    try {
      const match = await assignManualMatch({
        tenantId,
        reconciliationId,
        lineId,
        membershipInvoiceId: invoiceId || undefined,
        membershipInvoiceIds: invoiceIds.length > 0 ? invoiceIds : undefined,
        cashEntryId: cashEntryId || undefined,
        financeTransactionId: financeTransactionId || undefined,
        differenceReason: differenceReason || undefined,
        userId: admin.uid,
        userEmail: admin.email,
      });
      res.status(201).json({ ok: true, match });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao vincular.' });
    }
  });

  router.post('/:reconciliationId/lines/:lineId/cash-entry', async (req, res) => {
    if (!requireDb(res)) return;
    const admin = getAdmin(req);
    if (!admin?.uid) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }

    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    const lineId = String(req.params.lineId ?? '').trim();
    const metodo = String(req.body?.metodoPagamento ?? '').trim();

    try {
      const match = await registerCashEntryFromLine({
        tenantId,
        reconciliationId,
        lineId,
        categoria: String(req.body?.categoria ?? ''),
        descricao: String(req.body?.descricao ?? ''),
        metodoPagamento:
          metodo === 'pix' || metodo === 'cartao' || metodo === 'dinheiro' ? metodo : undefined,
        userId: admin.uid,
        userEmail: admin.email,
      });
      res.status(201).json({ ok: true, match });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao registrar lançamento.' });
    }
  });

  router.post('/:reconciliationId/lines/:lineId/undo', async (req, res) => {
    if (!requireDb(res)) return;
    const admin = getAdmin(req);
    if (!admin?.uid) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }

    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    const lineId = String(req.params.lineId ?? '').trim();

    try {
      const result = await undoReconciliationLine({
        tenantId,
        reconciliationId,
        lineId,
        userId: admin.uid,
        userEmail: admin.email,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao desfazer a conferência.' });
    }
  });

  router.post('/:reconciliationId/lines/:lineId/ignore', async (req, res) => {
    if (!requireDb(res)) return;
    const admin = getAdmin(req);
    if (!admin?.uid) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }

    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    const lineId = String(req.params.lineId ?? '').trim();

    try {
      const match = await ignoreReconciliationLine({
        tenantId,
        reconciliationId,
        lineId,
        reason: String(req.body?.reason ?? ''),
        userId: admin.uid,
      });
      res.status(201).json({ ok: true, match });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao conferir a linha.' });
    }
  });

  router.post('/:reconciliationId/matches/:matchId/confirm', async (req, res) => {
    if (!requireDb(res)) return;
    const admin = getAdmin(req);
    if (!admin?.uid) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }

    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    const matchId = String(req.params.matchId ?? '').trim();
    const reason = String(req.body?.reason ?? '').trim() || undefined;

    try {
      const match = await confirmReconciliationMatch({
        tenantId,
        reconciliationId,
        matchId,
        userId: admin.uid,
        userEmail: admin.email,
        reason,
      });
      res.json({ ok: true, match });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao confirmar match.';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/:reconciliationId/matches/:matchId/reject', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const reconciliationId = String(req.params.reconciliationId ?? '').trim();
    const matchId = String(req.params.matchId ?? '').trim();
    const reason = String(req.body?.reason ?? '').trim() || undefined;

    try {
      const match = await rejectReconciliationMatch(tenantId, reconciliationId, matchId, reason);
      res.json({ ok: true, match });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao rejeitar match.' });
    }
  });

  return router;
}
