import { Router, type Response } from 'express';
import { getPublicPaymentPageData } from '../modules/collections/scheduler.js';
import { getInvoiceBoletoPdf } from '../modules/billing/boleto-delivery.js';
import { loadAssociateCobrancas, readAssociateCobrancaToken } from '../modules/billing/associate-cobrancas.js';
import { createAssociatePixBundle, getAssociatePixBundle, PixBundleError } from '../modules/billing/pix-bundle.js';
import { SicoobApiError } from '../lib/sicoob/client.js';
import { prisma } from '../lib/prisma.js';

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

/** Títulos em aberto do associado, para a página pública de cobrança. */
router.get('/cobrancas/:token', async (req, res) => {
  const parsed = readAssociateCobrancaToken(String(req.params.token ?? ''));
  if (!parsed) {
    res.status(404).json({ error: 'Link inválido.' });
    return;
  }
  try {
    const pacote = await loadAssociateCobrancas(parsed.tenantId, parsed.associateId);
    res.json(pacote);
  } catch (err) {
    console.error('[public-billing] cobrancas', err);
    res.status(500).json({ error: 'Erro ao carregar cobranças.' });
  }
});

function sendPixBundleError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof PixBundleError) {
    res.status(err.httpStatus).json({ error: err.message });
    return;
  }
  console.error('[public-billing] pix agrupado', err);
  const status = err instanceof SicoobApiError ? 502 : 500;
  res.status(status).json({ error: fallback });
}

/** Gera um Pix único com a soma dos títulos escolhidos. Os títulos só são quitados quando ele for pago. */
router.post('/cobrancas/:token/pix-agrupado', async (req, res) => {
  const parsed = readAssociateCobrancaToken(String(req.params.token ?? ''));
  if (!parsed) {
    res.status(404).json({ error: 'Link inválido.' });
    return;
  }
  const raw = (req.body as { invoiceIds?: unknown } | undefined)?.invoiceIds;
  const invoiceIds = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  try {
    const bundle = await createAssociatePixBundle(parsed.tenantId, parsed.associateId, invoiceIds);
    res.json(bundle);
  } catch (err) {
    sendPixBundleError(res, err, 'Não foi possível gerar o Pix agora. Tente novamente em instantes.');
  }
});

router.get('/cobrancas/:token/pix-agrupado/:bundleId', async (req, res) => {
  const parsed = readAssociateCobrancaToken(String(req.params.token ?? ''));
  if (!parsed) {
    res.status(404).json({ error: 'Link inválido.' });
    return;
  }
  try {
    const bundle = await getAssociatePixBundle(parsed.tenantId, parsed.associateId, String(req.params.bundleId ?? ''));
    res.json(bundle);
  } catch (err) {
    sendPixBundleError(res, err, 'Não foi possível consultar o Pix.');
  }
});

router.get('/cobrancas/:token/pdf/:invoiceId', async (req, res) => {
  const parsed = readAssociateCobrancaToken(String(req.params.token ?? ''));
  if (!parsed) {
    res.status(404).json({ error: 'Link inválido.' });
    return;
  }
  const invoiceId = String(req.params.invoiceId ?? '').trim();
  const invoice = await prisma.membershipInvoice.findFirst({
    where: { id: invoiceId, tenantId: parsed.tenantId, associateId: parsed.associateId },
  });
  if (!invoice) {
    res.status(404).json({ error: 'Título não encontrado.' });
    return;
  }
  try {
    const result = await getInvoiceBoletoPdf(parsed.tenantId, invoiceId);
    res.json(result);
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Erro ao abrir o boleto.';
    res.status(err instanceof SicoobApiError ? 422 : 422).json({ error });
  }
});

export default router;
