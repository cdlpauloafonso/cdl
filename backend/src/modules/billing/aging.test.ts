import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateAging } from './aging.js';

describe('aggregateAging', () => {
  it('sums two invoices for the same associate', () => {
    const r = aggregateAging({
      asOf: '2026-12-14',
      invoices: [
        {
          associateId: 'a1',
          associateName: 'Empresa A',
          amountCents: 10000,
          dueDate: '2026-12-01',
          status: 'overdue',
        },
        {
          associateId: 'a1',
          associateName: 'Empresa A',
          amountCents: 5000,
          dueDate: '2026-12-10',
          status: 'open',
        },
      ],
    });
    assert.equal(r.associateCount, 1);
    assert.equal(r.totalCents, 15000);
    assert.equal(r.rows[0].invoiceCount, 2);
    assert.equal(r.rows[0].oldestDueDate, '2026-12-01');
    assert.equal(r.rows[0].maxDaysOverdue, 13);
  });

  it('ignores cancelled invoices', () => {
    const r = aggregateAging({
      asOf: '2026-12-14',
      invoices: [
        {
          associateId: 'a1',
          amountCents: 10000,
          dueDate: '2026-11-01',
          status: 'cancelled',
        },
        {
          associateId: 'a1',
          amountCents: 2000,
          dueDate: '2026-12-01',
          status: 'open',
        },
      ],
    });
    assert.equal(r.totalCents, 2000);
    assert.equal(r.rows[0].invoiceCount, 1);
  });

  it('returns zeros for empty input', () => {
    const r = aggregateAging({ asOf: '2026-12-14', invoices: [] });
    assert.equal(r.totalCents, 0);
    assert.equal(r.associateCount, 0);
    assert.deepEqual(r.rows, []);
  });
});
