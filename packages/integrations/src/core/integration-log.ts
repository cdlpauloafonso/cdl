import type { IntegrationProviderId } from './types.js';

export type IntegrationLogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Log técnico sanitizado — sem tokens, sem PII completa.
 */
export interface IntegrationLogEntry {
  id: string;
  tenantId: string;
  providerId: IntegrationProviderId;
  level: IntegrationLogLevel;
  action: string;
  message: string;
  correlationId?: string;
  externalId?: string;
  metadata?: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface IntegrationLogWriter {
  write(entry: Omit<IntegrationLogEntry, 'id' | 'createdAt'>): Promise<void>;
}

/** Remove campos sensíveis antes de persistir log */
export function sanitizeLogMetadata(
  input: Record<string, unknown>
): Record<string, string | number | boolean | null> {
  const blocked = new Set([
    'password',
    'token',
    'apiKey',
    'api_key',
    'authorization',
    'cpf',
    'cnpj',
    'email',
    'phone',
  ]);
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(input)) {
    if (blocked.has(key.toLowerCase())) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    } else if (value == null) {
      out[key] = null;
    }
  }
  return out;
}
