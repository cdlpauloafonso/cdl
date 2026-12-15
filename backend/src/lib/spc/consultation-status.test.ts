import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePaymentStatusMark,
  SpcInvalidStatusTransitionError,
} from './consultation-status.js';

describe('resolvePaymentStatusMark', () => {
  it('allows pendente → pago', () => {
    assert.deepEqual(resolvePaymentStatusMark('pendente', 'pago'), { action: 'update' });
  });

  it('allows pendente → cortesia', () => {
    assert.deepEqual(resolvePaymentStatusMark('pendente', 'cortesia'), { action: 'update' });
  });

  it('allows pendente → cancelada', () => {
    assert.deepEqual(resolvePaymentStatusMark('pendente', 'cancelada'), { action: 'update' });
  });

  it('second markPaid (already pago) is noop', () => {
    assert.deepEqual(resolvePaymentStatusMark('pago', 'pago'), { action: 'noop' });
  });

  it('markCourtesy from pago fails', () => {
    assert.throws(
      () => resolvePaymentStatusMark('pago', 'cortesia'),
      (err: unknown) => err instanceof SpcInvalidStatusTransitionError,
    );
  });

  it('markCancelled from pago fails', () => {
    assert.throws(
      () => resolvePaymentStatusMark('pago', 'cancelada'),
      (err: unknown) => err instanceof SpcInvalidStatusTransitionError,
    );
  });

  it('markPaid from cortesia fails', () => {
    assert.throws(() => resolvePaymentStatusMark('cortesia', 'pago'));
  });

  it('markCourtesy from cancelada fails', () => {
    assert.throws(() => resolvePaymentStatusMark('cancelada', 'cortesia'));
  });

  it('second markCourtesy is noop', () => {
    assert.deepEqual(resolvePaymentStatusMark('cortesia', 'cortesia'), { action: 'noop' });
  });

  it('second markCancelled is noop', () => {
    assert.deepEqual(resolvePaymentStatusMark('cancelada', 'cancelada'), { action: 'noop' });
  });
});