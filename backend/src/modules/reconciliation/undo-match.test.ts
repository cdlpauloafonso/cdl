import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { invoiceIdsPaidByMatch, reopenInvoiceStatus } from './undo-match.js';

describe('invoiceIdsPaidByMatch', () => {
  it('reabre só as faturas que esta conferência baixou', () => {
    assert.deepEqual(
      invoiceIdsPaidByMatch({
        settledInvoiceIds: ['fat-2'],
        linkedInvoiceIds: ['fat-1', 'fat-2'],
        auditPaidInvoiceIds: ['fat-1', 'fat-2'],
      }),
      ['fat-2'],
    );
  });

  it('em conferência antiga, usa o registro de baixa desta conciliação', () => {
    assert.deepEqual(
      invoiceIdsPaidByMatch({
        linkedInvoiceIds: ['fat-1', 'fat-2'],
        auditPaidInvoiceIds: ['fat-2'],
      }),
      ['fat-2'],
    );
  });

  it('não reabre fatura que já estava paga antes do vínculo', () => {
    assert.deepEqual(
      invoiceIdsPaidByMatch({
        linkedInvoiceIds: ['fat-paga'],
        auditPaidInvoiceIds: [],
      }),
      [],
    );
  });
});

describe('reopenInvoiceStatus', () => {
  it('devolve a fatura para vencida quando o vencimento já passou', () => {
    assert.equal(reopenInvoiceStatus('2026-12-10', '2026-12-23'), 'overdue');
  });

  it('devolve a fatura para em aberto quando o vencimento ainda não chegou', () => {
    assert.equal(reopenInvoiceStatus('2026-12-30', '2026-12-23'), 'open');
  });
});
