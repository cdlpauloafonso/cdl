import type { SpcPaymentStatus } from './types.js';

export const SPC_AMOUNT_BELOW_COST = 'SPC_AMOUNT_BELOW_COST' as const;

export class SpcAmountBelowCostError extends Error {
  readonly code = SPC_AMOUNT_BELOW_COST;

  constructor() {
    super(SPC_AMOUNT_BELOW_COST);
    this.name = 'SpcAmountBelowCostError';
  }
}

export type AssertReceivableAmountInput = {
  status: Extract<SpcPaymentStatus, 'pago' | 'cortesia'>;
  salePriceCents: number;
  receivedCents: number;
  spcCostCents: number;
};

export function assertReceivableAmount(input: AssertReceivableAmountInput): void {
  const { status, receivedCents, spcCostCents } = input;

  if (status === 'cortesia') {
    if (receivedCents !== 0) {
      throw new Error('Cortesia requires receivedCents to be 0');
    }
    return;
  }

  if (receivedCents < spcCostCents) {
    throw new SpcAmountBelowCostError();
  }
}