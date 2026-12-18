import 'dotenv/config';
import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import auth from './routes/auth.js';
import pages from './routes/pages.js';
import directors from './routes/directors.js';
import services from './routes/services.js';
import news from './routes/news.js';
import contact from './routes/contact.js';
import settings from './routes/settings.js';
import upload from './routes/upload.js';
import about from './routes/about.js';
import nossaCidade from './routes/nossa-cidade.js';
import asaas from './routes/asaas.js';
import sicoob from './routes/sicoob.js';
import publicInscriptions from './routes/public-inscriptions.js';
import credentialing from './routes/credentialing.js';
import certificates from './routes/certificates.js';
import resendIntegration from './routes/resend-integration.js';
import comunicachatIntegration from './routes/comunicachat-integration.js';
import adminCampaigns from './routes/admin-campaigns.js';
import adminAssociates from './routes/admin-associates.js';
import adminBilling from './routes/admin-billing.js';
import adminFinance from './routes/admin-finance.js';
import adminIntegrations from './routes/admin-integrations.js';
import adminSpc from './routes/spc.js';
import platformTenants from './routes/platform-tenants.js';
import publicBilling from './routes/public-billing.js';
import whatsappBroadcasts from './routes/whatsapp-broadcasts.js';
import { getCertificateEmailEffectiveConfig } from './lib/certificate-email/effective-config.js';
import { getComunicaChatEffectiveConfig } from './lib/comunicachat/effective-config.js';
import { startBroadcastWorker } from './modules/whatsapp-broadcasts/worker.js';
import { startSicoobSettlementWorker } from './lib/sicoob/boleto-settlement.js';
import { startOverdueWorker } from './modules/billing/invoice-repository.js';
import { startPixBundleWorker } from './modules/billing/pix-bundle.js';


const app = express();
const PORT = Number(process.env.PORT) || 4000;
const UPLOAD_DIR = process.env.UPLOAD_DIR ?? './uploads';

app.use(cors({ origin: process.env.FRONTEND_URL ?? true, credentials: true }));
app.use(express.json());
// Rota raiz para status
app.get('/', (_req, res) => {
  res.send('API CDL Paulo Afonso está rodando!');
});

app.use('/uploads', express.static(path.resolve(UPLOAD_DIR)));

app.use('/api/auth', auth);
app.use('/api/nossa-cidade', nossaCidade);
app.use('/api/pages', pages);
app.use('/api/directors', directors);
app.use('/api/services', services);
app.use('/api/news', news);
app.use('/api/contact', contact);
app.use('/api/settings', settings);
app.use('/api/upload', upload);
app.use('/api/about', about);
app.use('/api/asaas', asaas);
app.use('/api/sicoob', sicoob);
app.use('/api/resend', resendIntegration);
app.use('/api/comunicachat', comunicachatIntegration);
app.use('/api/public', publicInscriptions);
app.use('/api/public/billing', publicBilling);
app.use('/api', credentialing);
app.use('/api/admin/campaigns', adminCampaigns);
app.use('/api/admin/associates', adminAssociates);
app.use('/api/admin/billing', adminBilling);
app.use('/api/admin/finance', adminFinance);
app.use('/api/admin/integrations', adminIntegrations);
app.use('/api/admin/spc', adminSpc);
app.use('/api/whatsapp-broadcasts', whatsappBroadcasts);
app.use('/api/platform', platformTenants);
// Montado em /api/events para não interceptar /api/asaas/* com authMiddleware global
app.use('/api/events', certificates);

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Erro interno do servidor' });
});

app.listen(PORT, async () => {
  console.log(`API CDL Paulo Afonso rodando em http://localhost:${PORT}`);
  startBroadcastWorker();
  startSicoobSettlementWorker();
  startPixBundleWorker();
  startOverdueWorker();
  try {
    const certEmail = await getCertificateEmailEffectiveConfig();
    const status = certEmail.providerReady
      ? certEmail.enabled
        ? 'ativo'
        : 'desativado (CERTIFICATE_EMAIL_ENABLED=false)'
      : 'sem API key';
    console.log(
      `[certificate-email] Resend: ${status} · ambiente=${certEmail.environment} · origem=${certEmail.source} · from=${certEmail.fromAddress}`,
    );
  } catch {
    console.warn('[certificate-email] Não foi possível verificar configuração Resend.');
  }
  try {
    const wa = await getComunicaChatEffectiveConfig();
    const waStatus = wa.providerReady
      ? wa.enabled
        ? 'ativo'
        : 'desativado (COMUNICACHAT_ENABLED=false ou módulo off)'
      : 'sem credenciais';
    console.log(
      `[comunicachat] WhatsApp: ${waStatus} · bot=${wa.channelId || '—'} · origem=${wa.source}`,
    );
  } catch {
    console.warn('[comunicachat] Não foi possível verificar configuração ComunicaChat.');
  }
});
