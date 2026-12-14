import crypto from 'node:crypto';

const PREFIX = 'enc:v1:';

export function isIntegrationEncryptionEnabled(): boolean {
  return Boolean(process.env.INTEGRATIONS_ENCRYPTION_KEY?.trim());
}

function deriveKey(): Buffer {
  const raw = process.env.INTEGRATIONS_ENCRYPTION_KEY?.trim();
  if (!raw) throw new Error('INTEGRATIONS_ENCRYPTION_KEY não configurada.');
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

/** Criptografa segredo para persistência (AES-256-GCM). Sem chave, retorna texto plano (legado). */
export function protectSecretForStorage(plain: string): string {
  const trimmed = plain.trim();
  if (!trimmed) return '';
  if (!isIntegrationEncryptionEnabled()) return trimmed;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, tag, encrypted]).toString('base64');
  return `${PREFIX}${payload}`;
}

/** Descriptografa valor armazenado; valores legados sem prefixo passam direto. */
export function revealSecretFromStorage(stored: string | undefined | null): string {
  if (!stored) return '';
  if (!stored.startsWith(PREFIX)) return stored;
  if (!isIntegrationEncryptionEnabled()) {
    throw new Error('Credencial criptografada mas INTEGRATIONS_ENCRYPTION_KEY ausente no servidor.');
  }
  const buf = Buffer.from(stored.slice(PREFIX.length), 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function isEncryptedSecret(stored: string | undefined | null): boolean {
  return Boolean(stored?.startsWith(PREFIX));
}
