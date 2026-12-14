import { DEFAULT_TENANT_ID } from '../tenant.js';
import { isTenantIntegrationModuleEnabled } from '../integrations/tenant-module-store.js';
import { revealSecretFromStorage } from '../integrations/secret-crypto.js';
import {
  buildComunicaChatIntegrationPublic,
  readComunicaChatIntegrationDoc,
} from './integration-store.js';

export type ComunicaChatEffectiveConfig = {
  enabled: boolean;
  providerReady: boolean;
  clientToken: string;
  channelId: string;
  source: 'firestore' | 'env' | 'none';
  platformLicensed: boolean;
};

function envFallback() {
  return {
    enabled: process.env.COMUNICACHAT_ENABLED === 'true',
    clientToken: process.env.COMUNICACHAT_CLIENT_TOKEN?.trim() ?? '',
    channelId: (process.env.COMUNICACHAT_CHANNEL_ID?.trim() ?? '').replace(/\D/g, ''),
  };
}

export async function getComunicaChatEffectiveConfig(
  tenantId: string = DEFAULT_TENANT_ID,
): Promise<ComunicaChatEffectiveConfig> {
  const fallback = envFallback();
  const doc = await readComunicaChatIntegrationDoc(tenantId).catch(() => null);
  const pub = buildComunicaChatIntegrationPublic(doc, fallback);

  const clientToken =
    revealSecretFromStorage(doc?.clientToken) || fallback.clientToken || '';
  const channelId = doc?.channelId?.trim() || fallback.channelId || '';
  const platformLicensed = await isTenantIntegrationModuleEnabled(tenantId, 'comunicachat');

  const providerReady = Boolean(clientToken && channelId);
  const enabledSelf = typeof doc?.enabled === 'boolean' ? doc.enabled : fallback.enabled;
  const enabled = platformLicensed && providerReady && enabledSelf;

  return {
    enabled,
    providerReady,
    clientToken,
    channelId,
    source: pub.source,
    platformLicensed,
  };
}
