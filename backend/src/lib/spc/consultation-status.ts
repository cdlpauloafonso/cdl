import type { SpcPaymentStatus } from './types.js';

export const SPC_INVALID_STATUS_TRANSITION = 'SPC_INVALID_STATUS_TRANSITION' as const;

export class SpcInvalidStatusTransitionError extends Error {
  readonly code = SPC_INVALID_STATUS_TRANSITION;

  constructor(
    readonly from: SpcPaymentStatus,
    readonly to: SpcPaymentStatus,
  ) {
    super(`Invalid SPC consultation payment status transition: ${from} → ${to}`);
    this.name = 'SpcInvalidStatusTransitionError';
  }
}

export type MarkPaymentTarget = Extract<SpcPaymentStatus, 'pago' | 'cortesia' | 'cancelada'>;

/**
 * Guards paymentStatus updates for markPaid / markCourtesy / markCancelled.
 * - Only `pendente` may transition to another status.
 * - Same target as current → idempotent no-op.
 * - Never leave `pago` for another status.
 */
export function resolvePaymentStatusMark(
  current: SpcPaymentStatus,
  target: MarkPaymentTarget,
): { action: 'noop' } | { action: 'update' } {
  if (current === target) {
    return { action: 'noop' };
  }
  if (current === 'pago') {
    throw new SpcInvalidStatusTransitionError(current, target);
  }
  if (current !== 'pendente') {
    throw new SpcInvalidStatusTransitionError(current, target);
  }
  return { action: 'update' };
}