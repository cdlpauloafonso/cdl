import { Router } from 'express';
import { getPublicPaymentPageData } from '../modules/collections/scheduler.js';

const router = Router();

/** Página pública de pagamento — token opaco, sem auth. */
router.get('/pay/:token', async (req, res) => {
  const token = String(req.params.token ?? '').trim();
  if (!token) {
    res.status(400).json({ error: 'Token inválido.' });
    return;
  }

  try {
    const data = await getPublicPaymentPageData(token);
    if (data.expired) {
      res.status(410).json({ expired: true, error: 'Link expirado ou fatura já quitada.' });
      return;
    }
    res.json(data);
  } catch (err) {
    console.error('[public-billing] pay', err);
    res.status(500).json({ error: 'Erro ao carregar cobrança.' });
  }
});

export default router;
