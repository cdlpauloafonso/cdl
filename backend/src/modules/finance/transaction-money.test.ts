import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeTransactionTotal,
  displayTransactionStatus,
  remainingAmount,
  recurrenceOccurrenceDates,
  splitInstallments,
  statusAfterPayment,
} from './transaction-money.js';

describe('computeTransactionTotal', () => {
  it('separa desconto, juros e multa do valor original', () => {
    assert.equal(
      computeTransactionTotal({
        originalAmountCents: 10000,
        discountCents: 500,
        interestCents: 200,
        fineCents: 300,
      }),
      10000,
    );
  });
});

describe('splitInstallments', () => {
  it('fecha a soma das parcelas com o total e joga os centavos na última', () => {
    assert.deepEqual(splitInstallments(10000, 3), [3333, 3333, 3334]);
  });
});

describe('displayTransactionStatus', () => {
  it('marca vencido quando o vencimento passou e ainda há saldo', () => {
    assert.equal(
      displayTransactionStatus({
        status: 'pending',
        dueDate: '2026-12-01',
        remainingAmountCents: 1200,
        today: '2026-12-23',
      }),
      'overdue',
    );
  });

  it('não marca vencido no próprio dia do vencimento', () => {
    assert.equal(
      displayTransactionStatus({
        status: 'partial',
        dueDate: '2026-12-23',
        remainingAmountCents: 100,
        today: '2026-12-23',
      }),
      'partial',
    );
  });
});

describe('recurrenceOccurrenceDates', () => {
  it('gera 12 ocorrências mensais quando não há encerramento', () => {
    const dates = recurrenceOccurrenceDates({ startDate: '2026-01-31', frequency: 'monthly' });
    assert.equal(dates.length, 12);
    assert.equal(dates[1], '2026-02-28');
    assert.equal(dates[11], '2026-12-31');
  });

  it('para no encerramento da recorrência', () => {
    assert.deepEqual(
      recurrenceOccurrenceDates({
        startDate: '2026-12-01',
        frequency: 'weekly',
        endDate: '2026-12-16',
      }),
      ['2026-12-01', '2026-12-08', '2026-12-15'],
    );
  });
});

describe('statusAfterPayment', () => {
  it('usa recebido para receita quitada e pago para despesa quitada', () => {
    assert.equal(statusAfterPayment({ type: 'income', totalAmountCents: 500, paidAmountCents: 500 }), 'received');
    assert.equal(statusAfterPayment({ type: 'expense', totalAmountCents: 500, paidAmountCents: 200 }), 'partial');
    assert.equal(remainingAmount(500, 200), 300);
  });
});
