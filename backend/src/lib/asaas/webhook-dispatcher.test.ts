import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAsaasWebhookRoute } from './webhook-dispatcher.js';
import type { AsaasWebhookEvent } from './types.js';

describe('resolveAsaasWebhookRoute', () => {
  it('classifies billing reference', () => {
    assert.equal(
      resolveAsaasWebhookRoute('cdl:billing:tenant-a:inv-1'),
      'billing',
    );
  });

  it('classifies spc reference', () => {
    assert.equal(resolveAsaasWebhookRoute('cdl:spc:consult-uuid'), 'spc');
  });

  it('defaults to inscription', () => {
    assert.equal(resolveAsaasWebhookRoute('cdl:inscription:camp:ins'), 'inscription');
    assert.equal(resolveAsaasWebhookRoute(undefined), 'inscription');
  });

  it('spc payload routes before inscription handler would run', () => {
    const payload: AsaasWebhookEvent = {
      event: 'PAYMENT_RECEIVED',
      payment: {
        id: 'pay_1',
        externalReference: 'cdl:spc:c-99',
        status: 'RECEIVED',
        value: 80,
      },
    };
    assert.equal(resolveAsaasWebhookRoute(payload.payment?.externalReference), 'spc');
  });
});