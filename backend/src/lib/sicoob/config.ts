import {
  readSicoobIntegrationDoc,
  type SicoobEnvironment as SicoobEnvironmentDoc,
} from './integration-store.js';
import { revealSecretFromStorage } from '../integrations/secret-crypto.js';
import { resolveTenantId } from '../tenant.js';
import { isTenantIntegrationModuleEnabled } from '../integrations/tenant-module-store.js';

export type SicoobEnvironment = SicoobEnvironmentDoc;

export type SicoobEffectiveConfig = {
  env: SicoobEnvironment;
  clientId: string;
  clientSecret: string;
  certificateBase64: string;
  certificatePassphrase: string;
  pixKey: string;
  webhookToken: string;
  numeroCliente: number;
  numeroContaCorrente: number;
  codigoModalidade: number;
  baseUrl: string;
  tokenUrl: string;
  scopes: string[];
  enabled: boolean;
};

const PIX_SCOPES = ['cob.write', 'cob.read', 'webhook.write', 'webhook.read', 'pix.read'];
const BOLETO_SCOPES = ['boletos_inclusao', 'boletos_consulta', 'boletos_alteracao'];

function baseUrlFor(env: SicoobEnvironment): string {
  return env === 'production' ? 'https://api.sicoob.com.br' : 'https://sandbox.sicoob.com.br/sicoob/sandbox';
}

/**
 * @todo Confirmar contra o sandbox real — Sicoob costuma centralizar o OAuth num
 * servidor Keycloak compartilhado entre ambientes; não encontrei documentação
 * oficial acessível que confirme uma URL de token distinta para sandbox.
 */
function tokenUrlFor(_env: SicoobEnvironment): string {
  return 'https://auth.sicoob.com.br/auth/realms/cooperado/protocol/openid-connect/token';
}

function envFallback(): {
  env: SicoobEnvironment;
  clientId: string;
  certificateBase64: string;
  certificatePassphrase: string;
  pixKey: string;
} {
  return {
    env: (process.env.SICOOB_ENV?.trim().toLowerCase() === 'production' ? 'production' : 'sandbox') as SicoobEnvironment,
    clientId: process.env.SICOOB_CLIENT_ID?.trim() ?? '',
    certificateBase64: process.env.SICOOB_CERT_BASE64?.trim() ?? '',
    certificatePassphrase: process.env.SICOOB_CERT_PASSPHRASE?.trim() ?? '',
    pixKey: process.env.SICOOB_PIX_KEY?.trim() ?? '',
  };
}

/**
 * Configuração consolidada: Firestore (`integrations/{tenantId}__sicoob`) tem prioridade sobre
 * `.env`. `tenantId` é resolvido uma vez na rota (resolveTenantId(req)) e passado adiante — nunca
 * redescoberto aqui dentro.
 */
export async function getSicoobConfigEffective(
  tenantId: string = resolveTenantId(),
): Promise<SicoobEffectiveConfig> {
  const fallback = envFallback();

  let doc = null;
  try {
    doc = await readSicoobIntegrationDoc(tenantId);
  } catch {
    doc = null;
  }

  const environment: SicoobEnvironment =
    doc?.environment === 'production' || doc?.environment === 'sandbox' ? doc.environment : fallback.env;

  const enabledDb = typeof doc?.enabled === 'boolean' ? doc.enabled : null;
  const selfEnabled = enabledDb !== null ? enabledDb : process.env.SICOOB_ENABLED !== 'false';

  const clientId = doc?.clientId?.trim() || fallback.clientId;
  const clientSecret = revealSecretFromStorage(doc?.clientSecret) || process.env.SICOOB_CLIENT_SECRET?.trim() || '';
  const certificateBase64 = revealSecretFromStorage(doc?.certificateBase64) || fallback.certificateBase64;
  const certificatePassphrase =
    revealSecretFromStorage(doc?.certificatePassphrase) || fallback.certificatePassphrase;
  const pixKey = doc?.pixKey?.trim() || fallback.pixKey;
  const webhookToken = revealSecretFromStorage(doc?.webhookToken) || process.env.SICOOB_WEBHOOK_TOKEN?.trim() || '';
  const numeroCliente = doc?.numeroCliente ?? Number(process.env.SICOOB_NUMERO_CLIENTE ?? 0);
  const numeroContaCorrente = doc?.numeroContaCorrente ?? Number(process.env.SICOOB_NUMERO_CONTA_CORRENTE ?? 0);
  const codigoModalidade = doc?.codigoModalidade ?? Number(process.env.SICOOB_CODIGO_MODALIDADE ?? 0);

  const platformLicensed = await isTenantIntegrationModuleEnabled(tenantId, 'sicoob');

  return {
    env: environment,
    clientId,
    clientSecret,
    certificateBase64,
    certificatePassphrase,
    pixKey,
    webhookToken,
    numeroCliente,
    numeroContaCorrente,
    codigoModalidade,
    baseUrl: baseUrlFor(environment),
    tokenUrl: tokenUrlFor(environment),
    scopes: [...PIX_SCOPES, ...BOLETO_SCOPES],
    enabled: platformLicensed && Boolean(clientId) && Boolean(certificateBase64) && selfEnabled,
  };
}

export async function isSicoobConfiguredEffective(): Promise<boolean> {
  return (await getSicoobConfigEffective()).enabled;
}
