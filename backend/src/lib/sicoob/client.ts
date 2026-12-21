import { getSicoobDispatcher } from './certificate.js';
import type { SicoobEffectiveConfig } from './config.js';
import type { SicoobOAuthTokenResponse } from './types.js';

export class SicoobApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'SicoobApiError';
  }
}

type CachedToken = { accessToken: string; expiresAt: number };
const tokenCache = new Map<string, CachedToken>();

// Margem de segurança sobre o TTL informado (Sicoob costuma expirar em ~300s).
const TOKEN_SAFETY_MARGIN_MS = 30_000;

function tokenCacheKey(config: SicoobEffectiveConfig, scopes: string[]): string {
  return `${config.env}:${config.clientId}:${scopes.join(' ')}`;
}

/**
 * @todo Confirmar a URL do token OAuth2 contra o sandbox real — Sicoob normalmente usa
 * um servidor Keycloak compartilhado (auth.sicoob.com.br), mas isso não foi validado
 * contra a documentação oficial (portal é SPA, sem conteúdo acessível via fetch).
 */
async function fetchAccessToken(config: SicoobEffectiveConfig, scopes: string[]): Promise<CachedToken> {
  const dispatcher = getSicoobDispatcher({ pfxBase64: config.certificateBase64, passphrase: config.certificatePassphrase });

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: config.clientId,
    scope: scopes.join(' '),
  });

  const res = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    dispatcher,
  } as RequestInit & { dispatcher: typeof dispatcher });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    throw new SicoobApiError(`Sicoob OAuth HTTP ${res.status}`, res.status, data);
  }

  const token = data as SicoobOAuthTokenResponse;
  if (!token.access_token) throw new SicoobApiError('Sicoob OAuth sem access_token', res.status, data);

  return {
    accessToken: token.access_token,
    expiresAt: Date.now() + token.expires_in * 1000 - TOKEN_SAFETY_MARGIN_MS,
  };
}

export async function getSicoobAccessToken(
  config: SicoobEffectiveConfig,
  scopes: string[] = config.scopes,
): Promise<string> {
  const key = tokenCacheKey(config, scopes);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.accessToken;

  const fresh = await fetchAccessToken(config, scopes);
  tokenCache.set(key, fresh);
  return fresh.accessToken;
}

export async function sicoobRequest<T>(
  method: string,
  path: string,
  config: SicoobEffectiveConfig,
  body?: Record<string, unknown>,
  options?: { scopes?: string[] },
): Promise<T> {
  if (!config.enabled) throw new Error('SICOOB_NOT_CONFIGURED');

  const accessToken = await getSicoobAccessToken(config, options?.scopes ?? config.scopes);
  const dispatcher = getSicoobDispatcher({ pfxBase64: config.certificateBase64, passphrase: config.certificatePassphrase });
  const url = `${config.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      client_id: config.clientId,
    },
    body: body ? JSON.stringify(body) : undefined,
    dispatcher,
  } as RequestInit & { dispatcher: typeof dispatcher });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'mensagens' in data && Array.isArray((data as { mensagens: { mensagem?: string }[] }).mensagens)
        ? (data as { mensagens: { mensagem?: string }[] }).mensagens.map((m) => m.mensagem).filter(Boolean).join('; ')
        : `Sicoob HTTP ${res.status}`;
    throw new SicoobApiError(errMsg || `Sicoob HTTP ${res.status}`, res.status, data);
  }

  return data as T;
}
