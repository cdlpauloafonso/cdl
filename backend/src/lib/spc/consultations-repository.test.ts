import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePaymentStatusMark } from './consultation-status.js';

/** Repository mark* delegates to resolvePaymentStatusMark; keep transition contract here. */
describe('consultations-repository payment guards (transitions)', () => {
  it('documents idempotent second markPaid via transition helper', () => {
    assert.equal(resolvePaymentStatusMark('pago', 'pago').action, 'noop');
  });
});