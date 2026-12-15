import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertReceivableAmount,
  SpcAmountBelowCostError,
} from './payment-rules.js';

describe('assertReceivableAmount', () => {
  const cost = 5000;
  const sale = 8000;

  it('accepts cortesia with received 0', () => {
    assert.doesNotThrow(() =>
      assertReceivableAmount({
        status: 'cortesia',
        salePriceCents: sale,
        receivedCents: 0,
        spcCostCents: cost,
      }),
    );
  });

  it('accepts pago when received >= spc cost', () => {
    assert.doesNotThrow(() =>
      assertReceivableAmount({
        status: 'pago',
        salePriceCents: sale,
        receivedCents: sale,
        spcCostCents: cost,
      }),
    );
  });

  it('throws when pago received is below spc cost', () => {
    assert.throws(
      () =>
        assertReceivableAmount({
          status: 'pago',
          salePriceCents: sale,
          receivedCents: cost - 1,
          spcCostCents: cost,
        }),
      SpcAmountBelowCostError,
      /SPC_AMOUNT_BELOW_COST/,
    );
  });

  it('accepts discount below sale price but not below cost', () => {
    assert.doesNotThrow(() =>
      assertReceivableAmount({
        status: 'pago',
        salePriceCents: sale,
        receivedCents: cost,
        spcCostCents: cost,
      }),
    );
  });
});