import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { selectNoticeInvoices, type NoticeInvoice } from './notice-selection.js';

const today = '2026-12-16';

function invoice(partial: Partial<NoticeInvoice> & Pick<NoticeInvoice, 'id' | 'associateId' | 'dueDate'>): NoticeInvoice {
  return {
    billingPeriod: partial.dueDate.slice(0, 7),
    status: 'overdue',
    ...partial,
  };
}

describe('selectNoticeInvoices', () => {
  const rows: NoticeInvoice[] = [
    invoice({ id: 'i1', associateId: 'a1', dueDate: '2026-11-10', status: 'overdue' }),
    invoice({ id: 'i2', associateId: 'a1', dueDate: '2026-12-10', status: 'open' }),
    invoice({ id: 'i3', associateId: 'a2', dueDate: '2026-12-20', status: 'open' }),
    invoice({ id: 'i4', associateId: 'a3', dueDate: '2026-10-10', status: 'paid' }),
    invoice({ id: 'i5', associateId: 'a2', dueDate: '2027-01-10', status: 'open', billingPeriod: '2027-01' }),
  ];

  it('keeps overdue open titles when the scope is overdue', () => {
    const picked = selectNoticeInvoices(rows, { scope: 'overdue', upcomingDays: 7 }, today);
    assert.deepEqual(
      picked.map((row) => row.id),
      ['i1', 'i2'],
    );
  });

  it('keeps titles inside the due-date period', () => {
    const picked = selectNoticeInvoices(
      rows,
      { scope: 'open', upcomingDays: 7, dueFrom: '2026-12-01', dueTo: '2026-12-31' },
      today,
    );
    assert.deepEqual(
      picked.map((row) => row.id),
      ['i2', 'i3'],
    );
  });

  it('sends only the selected invoice ids', () => {
    const picked = selectNoticeInvoices(
      rows,
      { scope: 'open', upcomingDays: 7, invoiceIds: ['i3', 'i4'] },
      today,
    );
    assert.deepEqual(
      picked.map((row) => row.id),
      ['i3'],
    );
  });

  it('keeps titles of the selected competence', () => {
    const picked = selectNoticeInvoices(
      rows,
      { scope: 'open', upcomingDays: 7, billingPeriod: '2026-12' },
      today,
    );
    assert.deepEqual(
      picked.map((row) => row.id),
      ['i2', 'i3'],
    );
  });

  it('sends the open titles of the selected associates inside the period', () => {
    const picked = selectNoticeInvoices(
      rows,
      {
        scope: 'overdue',
        upcomingDays: 7,
        associateIds: ['a1'],
        dueFrom: '2026-12-01',
        dueTo: '2026-12-31',
      },
      today,
    );
    assert.deepEqual(
      picked.map((row) => row.id),
      ['i2'],
    );
  });
});
