import type { IntegrationContext, IntegrationProviderId } from './types.js';

export type IntegrationEventStatus =
  | 'received'
  | 'processing'
  | 'processed'
  | 'failed'
  | 'skipped';

/**
 * Evento normalizado após recebimento de webhook ou polling.
 */
export interface IntegrationEvent<TPayload = unknown> {
  id: string;
  providerId: IntegrationProviderId;
  tenantId: string;
  externalEventId: string;
  eventType: string;
  payload: TPayload;
  receivedAt: string;
  status: IntegrationEventStatus;
  idempotencyKey: string;
  correlationId?: string;
}

export interface IntegrationEventHandlerResult {
  status: 'processed' | 'skipped' | 'failed';
  message?: string;
}

export type IntegrationEventHandler<TPayload = unknown> = (
  event: IntegrationEvent<TPayload>,
  ctx: IntegrationContext
) => Promise<IntegrationEventHandlerResult>;
