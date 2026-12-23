import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIgnoreReason, planStatementMerge } from './statement-merge.js';
import type { ParsedStatementLine } from './types.js';

function line(partial: Partial<ParsedStatementLine> & Pick<ParsedStatementLine, 'amountCents'>): ParsedStatementLine {
  return {
    transactionDate: partial.transactionDate ?? '2026-12-10',
    amountCents: partial.amountCents,
    description: partial.description ?? 'PIX RECEBIDO',
    bankReference: partial.bankReference,
    externalReference: partial.externalReference,
    direction: partial.direction ?? 'credit',
  };
}

describe('planStatementMerge', () => {
  it('não repete linha que já está na importação do mesmo período', () => {
    const existing = [
      {
        id: 'linha-1',
        ...line({ amountCents: 12000, bankReference: 'tx-1', description: 'PIX MARIA' }),
      },
    ];
    const plan = planStatementMerge(existing, [
      line({ amountCents: 12000, bankReference: 'tx-1', description: 'PIX MARIA' }),
      line({ amountCents: 8000, bankReference: 'tx-2', description: 'PIX JOAO' }),
    ]);

    assert.equal(plan.keptCount, 1);
    assert.equal(plan.additions.length, 1);
    assert.equal(plan.additions[0]?.bankReference, 'tx-2');
  });

  it('mantém as duas linhas quando o banco repete valor e descrição sem referência', () => {
    const existing = [
      { id: 'linha-1', ...line({ amountCents: 500, description: 'TARIFA' , direction: 'debit' }) },
    ];
    const plan = planStatementMerge(existing, [
      line({ amountCents: 500, description: 'TARIFA', direction: 'debit' }),
      line({ amountCents: 500, description: 'TARIFA', direction: 'debit' }),
    ]);

    assert.equal(plan.keptCount, 1);
    assert.equal(plan.additions.length, 1);
  });

  it('não trata entrada e saída do mesmo valor como a mesma linha', () => {
    const existing = [
      { id: 'linha-1', ...line({ amountCents: 2500, description: 'TRANSFERENCIA', direction: 'credit' }) },
    ];
    const plan = planStatementMerge(existing, [
      line({ amountCents: 2500, description: 'TRANSFERENCIA', direction: 'debit' }),
    ]);

    assert.equal(plan.keptCount, 0);
    assert.equal(plan.additions.length, 1);
    assert.equal(plan.additions[0]?.direction, 'debit');
  });
});

describe('normalizeIgnoreReason', () => {
  it('exige um motivo para conferir a linha sem lançamento', () => {
    assert.throws(() => normalizeIgnoreReason('  '), /motivo/i);
    assert.equal(normalizeIgnoreReason('  Tarifa bancária  '), 'Tarifa bancária');
  });
});
