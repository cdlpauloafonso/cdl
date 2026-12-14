import type { IntegrationContext } from './types.js';
import type { IntegrationEvent, IntegrationEventHandlerResult } from './integration-event.js';

export type WebhookHeaders = Record<string, string | string[] | undefined>;

export interface WebhookValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Handler de webhook por provedor — validação, idempotência e processamento.
 */
export interface WebhookHandler<TPayload = unknown> {
  readonly providerId: string;

  /** Valida assinatura, token ou mTLS */
  validateRequest(
    headers: WebhookHeaders,
    rawBody: string | Uint8Array,
    ctx: IntegrationContext
  ): Promise<WebhookValidationResult>;

  /** Extrai chave única para deduplicação */
  idempotencyKey(payload: TPayload, headers: WebhookHeaders): string;

  /** Normaliza payload bruto para IntegrationEvent */
  parseEvent(
    payload: TPayload,
    headers: WebhookHeaders,
    ctx: IntegrationContext
  ): Promise<IntegrationEvent<TPayload>>;

  /** Regra de negócio — atualizar cobrança, inscrição, etc. */
  handle(
    event: IntegrationEvent<TPayload>,
    ctx: IntegrationContext
  ): Promise<IntegrationEventHandlerResult>;
}
