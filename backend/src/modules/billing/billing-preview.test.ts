import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyBillingPreview } from './billing-preview.js';

describe('classifyBillingPreview', () => {
  it('puts active membership without invoice in not_invoiced', () => {
    const r = classifyBillingPreview({
      billingPeriod: '2026-12',
      memberships: [{ id: 'm1', associateId: 'a1', amountCents: 10000 }],
      invoices: [],
    });
    assert.equal(r.counts.not_invoiced, 1);
    assert.equal(r.rows[0].bucket, 'not_invoiced');
  });

  it('classifies open and paid invoices', () => {
    const r = classifyBillingPreview({
      billingPeriod: '2026-12',
      memberships: [
        { id: 'm1', associateId: 'a1', amountCents: 10000 },
        { id: 'm2', associateId: 'a2', amountCents: 20000 },
      ],
      invoices: [
        { id: 'i1', membershipId: 'm1', associateId: 'a1', amountCents: 10000, status: 'open' },
        { id: 'i2', membershipId: 'm2', associateId: 'a2', amountCents: 20000, status: 'paid' },
      ],
    });
    assert.equal(r.counts.open, 1);
    assert.equal(r.counts.paid, 1);
    assert.equal(r.totalsCents.paid, 20000);
  });

  it('maps cancelled invoice to other and does not treat as not_invoiced', () => {
    const r = classifyBillingPreview({
      billingPeriod: '2026-12',
      memberships: [{ id: 'm1', associateId: 'a1', amountCents: 5000 }],
      invoices: [
        { id: 'i1', membershipId: 'm1', associateId: 'a1', amountCents: 5000, status: 'cancelled' },
      ],
    });
    assert.equal(r.counts.not_invoiced, 0);
    assert.equal(r.counts.other, 1);
  });
});
