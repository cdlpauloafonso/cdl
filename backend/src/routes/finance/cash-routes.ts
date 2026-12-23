import { Router } from 'express';
import { getAdminFirestore } from '../../lib/firebase-admin.js';
import { resolveTenantId } from '../../lib/tenant.js';
import {
  createCashCategory,
  createCashEntry,
  deleteCashCategory,
  deleteCashEntry,
  getCashSummary,
  listCashCategories,
  listCashEntries,
  renameCashEntryCategories,
  updateCashCategory,
  updateCashEntry,
} from '../../modules/finance/cash-book-repository.js';
import {
  deactivateManagedFinanceCategory,
  ensureFinanceCategoryForCashName,
  normalizeFinanceCategoryName,
  renameManagedFinanceCategory,
} from '../../modules/finance/transaction-repository.js';

function requireDb(res: import('express').Response) {
  const db = getAdminFirestore();
  if (!db) {
    res.status(503).json({ error: 'Firebase Admin não configurado no servidor.' });
    return null;
  }
  return db;
}

export function createCashRouter(): Router {
  const router = Router();

  router.get('/summary', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    try {
      const summary = await getCashSummary(tenantId);
      res.json({ tenantId, summary });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao calcular resumo.' });
    }
  });

  router.get('/categories', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    try {
      const categories = await listCashCategories(tenantId);
      res.json({ tenantId, categories });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar categorias.' });
    }
  });

  router.post('/categories', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const nome = String(req.body?.nome ?? '').trim();
    if (!nome) {
      res.status(400).json({ error: 'nome é obrigatório.' });
      return;
    }
    try {
      const existing = (await listCashCategories(tenantId)).find(
        (category) => normalizeFinanceCategoryName(category.nome) === normalizeFinanceCategoryName(nome),
      );
      if (existing) {
        res.status(400).json({ error: 'Já existe uma categoria com esse nome.' });
        return;
      }
      const category = await createCashCategory(tenantId, {
        nome,
        descricao: String(req.body?.descricao ?? '').trim(),
      });
      await ensureFinanceCategoryForCashName(tenantId, category.nome);
      res.status(201).json({ ok: true, category });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar categoria.' });
    }
  });

  router.patch('/categories/:categoryId', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const categoryId = String(req.params.categoryId ?? '').trim();
    const nome = String(req.body?.nome ?? '').trim();
    if (!nome) {
      res.status(400).json({ error: 'nome é obrigatório.' });
      return;
    }
    try {
      const duplicate = (await listCashCategories(tenantId)).find(
        (category) =>
          category.id !== categoryId &&
          normalizeFinanceCategoryName(category.nome) === normalizeFinanceCategoryName(nome),
      );
      if (duplicate) {
        res.status(400).json({ error: 'Já existe uma categoria com esse nome.' });
        return;
      }
      const category = await updateCashCategory(tenantId, categoryId, {
        nome,
        descricao: String(req.body?.descricao ?? '').trim(),
      });
      try {
        await renameManagedFinanceCategory(tenantId, category.previousNome, category.nome);
        await renameCashEntryCategories(tenantId, category.previousNome, category.nome);
      } catch (syncError) {
        await renameManagedFinanceCategory(tenantId, category.nome, category.previousNome).catch(() => undefined);
        await renameCashEntryCategories(tenantId, category.nome, category.previousNome).catch(() => undefined);
        await updateCashCategory(tenantId, categoryId, {
          nome: category.previousNome,
          descricao: String(req.body?.descricao ?? '').trim(),
        });
        throw syncError;
      }
      res.json({ ok: true, category: { id: category.id, nome: category.nome, descricao: category.descricao, tenantId: category.tenantId } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar categoria.';
      res.status(msg.includes('não encontrada') ? 404 : 400).json({ error: msg });
    }
  });

  router.delete('/categories/:categoryId', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const categoryId = String(req.params.categoryId ?? '').trim();
    try {
      const category = await deleteCashCategory(tenantId, categoryId);
      await deactivateManagedFinanceCategory(tenantId, category.nome);
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao excluir categoria.';
      res.status(msg.includes('não encontrada') ? 404 : 400).json({ error: msg });
    }
  });

  router.get('/entries', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    try {
      const entries = await listCashEntries(tenantId);
      res.json({ tenantId, entries, total: entries.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar lançamentos.' });
    }
  });

  router.post('/entries', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const body = req.body as Record<string, unknown>;
    try {
      const entry = await createCashEntry(tenantId, {
        data: String(body.data ?? ''),
        descricao: String(body.descricao ?? ''),
        categoria: String(body.categoria ?? ''),
        tipo: body.tipo as 'entrada' | 'saida',
        valor: Number(body.valor),
        metodo_pagamento: body.metodo_pagamento as 'pix' | 'cartao' | 'dinheiro',
        status: (body.status as 'confirmado' | 'pendente') ?? 'confirmado',
      });
      res.status(201).json({ ok: true, entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar lançamento.' });
    }
  });

  router.patch('/entries/:entryId', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const entryId = String(req.params.entryId ?? '').trim();
    try {
      await updateCashEntry(tenantId, entryId, req.body ?? {});
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar.';
      res.status(msg.includes('não encontrado') ? 404 : 400).json({ error: msg });
    }
  });

  router.delete('/entries/:entryId', async (req, res) => {
    if (!requireDb(res)) return;
    const tenantId = resolveTenantId(req);
    const entryId = String(req.params.entryId ?? '').trim();
    try {
      await deleteCashEntry(tenantId, entryId);
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao excluir.';
      res.status(msg.includes('não encontrado') ? 404 : 400).json({ error: msg });
    }
  });

  return router;
}
