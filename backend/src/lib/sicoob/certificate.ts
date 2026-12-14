import crypto from 'node:crypto';
import { Agent } from 'undici';

/**
 * Monta o dispatcher mTLS usado em toda chamada ao Sicoob (inclusive o endpoint de
 * token OAuth2, que também exige o certificado). Primeira implementação de mTLS
 * neste repositório — não havia precedente de `https.Agent`/certificado antes disso.
 */

type CertMaterial = {
  pfxBase64: string;
  passphrase: string;
};

const agentCache = new Map<string, Agent>();

function cacheKey(material: CertMaterial): string {
  return crypto.createHash('sha256').update(`${material.pfxBase64}:${material.passphrase}`).digest('hex');
}

export function getSicoobDispatcher(material: CertMaterial): Agent {
  const key = cacheKey(material);
  const cached = agentCache.get(key);
  if (cached) return cached;

  let pfx: Buffer;
  try {
    pfx = Buffer.from(material.pfxBase64, 'base64');
  } catch {
    throw new Error('SICOOB_CERTIFICATE_INVALID');
  }
  if (pfx.length === 0) throw new Error('SICOOB_CERTIFICATE_MISSING');

  const agent = new Agent({
    connect: {
      pfx,
      passphrase: material.passphrase,
    },
  });

  agentCache.set(key, agent);
  return agent;
}

/** Usado ao trocar credenciais (admin salva novo certificado) para descartar agents antigos. */
export function clearSicoobDispatcherCache(): void {
  agentCache.clear();
}
