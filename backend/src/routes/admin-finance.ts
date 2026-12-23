import { Router } from 'express';
import { requireAdminAuth } from '../lib/admin-auth.js';
import { resolveTenantId } from '../lib/tenant.js';
import { createReconciliationRouter } from './finance/reconciliation-routes.js';
import { createCashRouter } from './finance/cash-routes.js';
import { createFinanceTransactionRouter } from './finance/transaction-routes.js';

const router = Router();

router.use(requireAdminAuth);

/** Resumo do módulo financeiro (Etapa 15). */
router.get('/', async (req, res) => {
  const tenantId = resolveTenantId(req);
  res.json({
    module: 'finance',
    tenantId,
    sections: {
      reconciliations: true,
      bankAccounts: true,
      payables: false,
      receivables: false,
      cash: true,
      transactions: true,
      reports: false,
    },
  });
});

router.use('/reconciliations', createReconciliationRouter());
router.use('/cash', createCashRouter());
router.use('/', createFinanceTransactionRouter());

export default router;
