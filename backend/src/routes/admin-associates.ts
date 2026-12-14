import { Router } from 'express';
import { requireAdminAuth } from '../lib/admin-auth.js';
import { getAdminFirestore } from '../lib/firebase-admin.js';
import { getAssociadoById, listAssociadosByTenant } from '../modules/associates/repository.js';
import { resolveTenantId } from '../lib/tenant.js';

const router = Router();

router.use(requireAdminAuth);

/** Lista associados do tenant via Admin SDK. */
router.get('/', async (req, res) => {
  const db = getAdminFirestore();
  if (!db) {
    res.status(503).json({ error: 'Firebase Admin não configurado no servidor.' });
    return;
  }

  const tenantId = resolveTenantId(req);
  try {
    const associados = await listAssociadosByTenant(tenantId);
    res.json({ tenantId, associados, total: associados.length });
  } catch (err) {
    console.error('[admin-associates] list failed', tenantId, err);
    res.status(500).json({ error: 'Erro ao listar associados.' });
  }
});

/** Detalhe de um associado. */
router.get('/:associateId', async (req, res) => {
  const db = getAdminFirestore();
  if (!db) {
    res.status(503).json({ error: 'Firebase Admin não configurado no servidor.' });
    return;
  }

  const associateId = String(req.params.associateId ?? '').trim();
  if (!associateId) {
    res.status(400).json({ error: 'ID do associado inválido.' });
    return;
  }

  const tenantId = resolveTenantId(req);
  try {
    const associado = await getAssociadoById(tenantId, associateId);
    if (!associado) {
      res.status(404).json({ error: 'Associado não encontrado.' });
      return;
    }
    res.json({ tenantId, associado });
  } catch (err) {
    console.error('[admin-associates] get failed', associateId, err);
    res.status(500).json({ error: 'Erro ao carregar associado.' });
  }
});

export default router;
