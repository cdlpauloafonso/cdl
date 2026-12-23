import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { resolveTenantId } from '../../lib/tenant.js';
import {
  addFinanceAttachment,
  cancelFinanceTransaction,
  createFinanceAccount,
  createFinanceCategory,
  createFinanceContact,
  createFinanceCostCenter,
  createFinanceTransaction,
  ensureFinanceDefaults,
  getFinanceReports,
  getFinanceTransaction,
  listFinanceAccountBalances,
  listFinanceCategories,
  listFinanceContacts,
  listFinanceCostCenters,
  listFinanceTransactions,
  migrateLegacyCashEntries,
  registerFinancePayment,
  reverseFinanceTransaction,
  type CreateFinanceTransactionInput,
} from '../../modules/finance/transaction-repository.js';

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? './uploads', 'finance');

function getAdmin(req: import('express').Request) {
  return (req as import('express').Request & { admin?: { uid: string; email?: string } }).admin;
}

function actorOf(req: import('express').Request) {
  const admin = getAdmin(req);
  if (!admin?.uid) return null;
  return { userId: admin.uid, userEmail: admin.email };
}

try {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
} catch {
  /* pasta criada no deploy */
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = /^(application\/pdf|image\/jpeg|image\/png)$/i.test(file.mimetype);
    if (allowed) cb(null, true);
    else cb(new Error('Anexe PDF, JPG ou PNG.'));
  },
});

function centsFromBody(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  const text = String(value ?? '').trim();
  if (!text) return 0;
  if (/^\d+$/.test(text)) return Number(text);
  const normalized = text.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
  const amount = Number(normalized);
  if (!Number.isFinite(amount)) throw new Error('Valor inválido.');
  return Math.round(amount * 100);
}

export function createFinanceTransactionRouter(): Router {
  const router = Router();

  router.get('/categories', async (req, res) => {
    try {
      const tenantId = resolveTenantId(req);
      await ensureFinanceDefaults(tenantId);
      res.json({ categories: await listFinanceCategories(tenantId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar categorias.' });
    }
  });

  router.post('/categories', async (req, res) => {
    try {
      const category = await createFinanceCategory(resolveTenantId(req), {
        name: String(req.body?.name ?? ''),
        parentId: String(req.body?.parentId ?? '').trim() || undefined,
      });
      res.status(201).json({ category });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar categoria.' });
    }
  });

  router.get('/accounts', async (req, res) => {
    try {
      const tenantId = resolveTenantId(req);
      await ensureFinanceDefaults(tenantId);
      res.json({ accounts: await listFinanceAccountBalances(tenantId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar contas.' });
    }
  });

  router.post('/accounts', async (req, res) => {
    try {
      const kind = String(req.body?.kind ?? '');
      if (kind !== 'bank' && kind !== 'cash' && kind !== 'wallet') {
        res.status(400).json({ error: 'Tipo de conta inválido.' });
        return;
      }
      const account = await createFinanceAccount(resolveTenantId(req), {
        name: String(req.body?.name ?? ''),
        kind,
        institution: String(req.body?.institution ?? ''),
        agency: String(req.body?.agency ?? ''),
        accountNumber: String(req.body?.accountNumber ?? ''),
      });
      res.status(201).json({ account });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar conta.' });
    }
  });

  router.get('/cost-centers', async (req, res) => {
    res.json({ costCenters: await listFinanceCostCenters(resolveTenantId(req)) });
  });

  router.post('/cost-centers', async (req, res) => {
    try {
      const costCenter = await createFinanceCostCenter(resolveTenantId(req), String(req.body?.name ?? ''));
      res.status(201).json({ costCenter });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar centro de custo.' });
    }
  });

  router.get('/contacts', async (req, res) => {
    const contacts = await listFinanceContacts(resolveTenantId(req), String(req.query.q ?? ''));
    res.json({ contacts });
  });

  router.post('/contacts', async (req, res) => {
    try {
      const kind = String(req.body?.kind ?? 'supplier');
      if (!['customer', 'supplier', 'employee', 'payee'].includes(kind)) {
        res.status(400).json({ error: 'Tipo de contato inválido.' });
        return;
      }
      const contact = await createFinanceContact(resolveTenantId(req), {
        kind: kind as 'customer' | 'supplier' | 'employee' | 'payee',
        name: String(req.body?.name ?? ''),
        document: String(req.body?.document ?? ''),
        phone: String(req.body?.phone ?? ''),
        email: String(req.body?.email ?? ''),
      });
      res.status(201).json({ contact });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar contato.' });
    }
  });

  router.get('/transactions', async (req, res) => {
    try {
      const type = String(req.query.type ?? '');
      res.json({
        transactions: await listFinanceTransactions(resolveTenantId(req), {
          type: type === 'income' || type === 'expense' || type === 'transfer' ? type : undefined,
          openOnly: String(req.query.open ?? '') === '1',
        }),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao listar transações.' });
    }
  });

  router.get('/reports', async (req, res) => {
    try {
      const report = await getFinanceReports(
        resolveTenantId(req),
        String(req.query.from ?? ''),
        String(req.query.to ?? ''),
      );
      res.json({ report });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao montar relatório.' });
    }
  });

  router.post('/migrate-legacy', async (req, res) => {
    const actor = actorOf(req);
    if (!actor) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }
    try {
      const result = await migrateLegacyCashEntries(resolveTenantId(req), actor);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao migrar o livro caixa.' });
    }
  });

  router.get('/transactions/:id', async (req, res) => {
    try {
      const transaction = await getFinanceTransaction(resolveTenantId(req), String(req.params.id ?? ''));
      if (!transaction) {
        res.status(404).json({ error: 'Transação não encontrada.' });
        return;
      }
      res.json({ transaction });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar transação.' });
    }
  });

  router.post('/transactions', async (req, res) => {
    const actor = actorOf(req);
    if (!actor) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }
    try {
      const body = req.body ?? {};
      const input: CreateFinanceTransactionInput = {
        type: body.type,
        description: String(body.description ?? ''),
        categoryId: String(body.categoryId ?? '').trim() || undefined,
        subcategoryId: String(body.subcategoryId ?? '').trim() || undefined,
        costCenterId: String(body.costCenterId ?? '').trim() || undefined,
        originalAmountCents: centsFromBody(body.originalAmountCents ?? body.amount),
        discountCents: centsFromBody(body.discountCents ?? 0),
        surchargeCents: centsFromBody(body.surchargeCents ?? 0),
        interestCents: centsFromBody(body.interestCents ?? 0),
        fineCents: centsFromBody(body.fineCents ?? 0),
        competenceDate: String(body.competenceDate ?? ''),
        issueDate: String(body.issueDate ?? '').trim() || undefined,
        dueDate: String(body.dueDate ?? '').trim() || undefined,
        paymentDate: String(body.paymentDate ?? '').trim() || undefined,
        paidAmountCents: centsFromBody(body.paidAmountCents ?? 0),
        contactId: String(body.contactId ?? '').trim() || undefined,
        accountId: String(body.accountId ?? '').trim() || undefined,
        destinationAccountId: String(body.destinationAccountId ?? '').trim() || undefined,
        paymentMethod: String(body.paymentMethod ?? '').trim() || undefined,
        status: body.status === 'draft' ? 'draft' : undefined,
        scheduleKind: body.scheduleKind,
        installmentCount: body.installmentCount ? Number(body.installmentCount) : undefined,
        recurrenceFrequency: body.recurrenceFrequency,
        recurrenceEndDate: String(body.recurrenceEndDate ?? '').trim() || undefined,
        notes: String(body.notes ?? ''),
      };
      if (!['income', 'expense', 'transfer'].includes(input.type)) {
        res.status(400).json({ error: 'Tipo de movimentação inválido.' });
        return;
      }
      const transaction = await createFinanceTransaction(resolveTenantId(req), input, actor);
      res.status(201).json({ transaction });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao cadastrar transação.' });
    }
  });

  router.post('/transactions/:id/payments', async (req, res) => {
    const actor = actorOf(req);
    if (!actor) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }
    try {
      const transaction = await registerFinancePayment(
        resolveTenantId(req),
        String(req.params.id ?? ''),
        {
          amountCents: centsFromBody(req.body?.amountCents ?? req.body?.amount),
          paidAt: String(req.body?.paidAt ?? ''),
          method: String(req.body?.method ?? ''),
          notes: String(req.body?.notes ?? ''),
        },
        actor,
      );
      res.status(201).json({ transaction });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao registrar baixa.' });
    }
  });

  router.post('/transactions/:id/reverse', async (req, res) => {
    const actor = actorOf(req);
    if (!actor) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }
    try {
      const transaction = await reverseFinanceTransaction(
        resolveTenantId(req),
        String(req.params.id ?? ''),
        String(req.body?.reason ?? ''),
        actor,
      );
      res.json({ transaction });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao estornar.' });
    }
  });

  router.post('/transactions/:id/cancel', async (req, res) => {
    const actor = actorOf(req);
    if (!actor) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }
    try {
      const transaction = await cancelFinanceTransaction(
        resolveTenantId(req),
        String(req.params.id ?? ''),
        String(req.body?.reason ?? ''),
        actor,
      );
      res.json({ transaction });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao cancelar.' });
    }
  });

  router.post('/transactions/:id/attachments', upload.single('file'), async (req, res) => {
    const actor = actorOf(req);
    if (!actor) {
      res.status(401).json({ error: 'Administrador não identificado.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Anexe um arquivo.' });
      return;
    }
    try {
      const kind = String(req.body?.kind ?? 'other');
      const attachment = await addFinanceAttachment(
        resolveTenantId(req),
        String(req.params.id ?? ''),
        {
          kind: (['invoice', 'receipt', 'payment_proof', 'boleto', 'contract', 'other'].includes(kind)
            ? kind
            : 'other') as 'invoice' | 'receipt' | 'payment_proof' | 'boleto' | 'contract' | 'other',
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          url: `/uploads/finance/${req.file.filename}`,
        },
        actor,
      );
      res.status(201).json({ attachment });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao anexar arquivo.' });
    }
  });

  return router;
}
