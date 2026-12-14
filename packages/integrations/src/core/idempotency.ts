/**
 * Garante processamento único de webhooks e jobs.
 * Implementação futura: Redis SET NX ou tabela integration_idempotency.
 */

export interface IdempotencyStore {
  /** Retorna true se a chave foi registrada (primeira vez) */
  tryAcquire(key: string, ttlSeconds: number): Promise<boolean>;
  release?(key: string): Promise<void>;
}

export interface IdempotencyRecord {
  key: string;
  tenantId: string;
  providerId: string;
  status: 'processing' | 'completed' | 'failed';
  createdAt: string;
  completedAt?: string;
}

export function buildIdempotencyKey(
  parts: Array<string | undefined | null>
): string {
  return parts.filter(Boolean).join(':');
}
