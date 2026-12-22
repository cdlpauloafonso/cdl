import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertInvoiceGroupFitsLine,
  buildInvoiceMatchSuggestions,
  collectLineMatchReferences,
  type MatchInvoiceCandidate,
} from './match-engine.js';

describe('collectLineMatchReferences', () => {
  it('considera FITID e nosso número da liquidação', () => {
    const refs = collectLineMatchReferences({
      bankReference: '20261130171341',
      externalReference: '686141',
      description: 'CRÉD.LIQUIDAÇÃO COBRANÇA',
    });
    assert.deepEqual(refs, ['20261130171341', '686141']);
  });
});

function invoice(partial: Partial<MatchInvoiceCandidate> & Pick<MatchInvoiceCandidate, 'id' | 'associateName'>): MatchInvoiceCandidate {
  return {
    associateId: partial.associateId ?? partial.id,
    billingPeriod: '2026-12',
    amountCents: 1200,
    dueDate: '2026-12-10',
    status: 'open',
    paidAt: null,
    cnpj: '',
    ...partial,
  };
}

describe('buildInvoiceMatchSuggestions', () => {
  it('sugere a fatura quando o Pix traz o nome, mesmo com várias mensalidades de R$ 12,00', () => {
    const suggestions = buildInvoiceMatchSuggestions({
      lines: [
        {
          id: 'line-1',
          transactionDate: '2026-11-30',
          amountCents: 1200,
          description: 'PIX RECEBIDO - OUTRA IF · Pix recebido Julio Cesar de Mour',
        },
      ],
      invoices: [
        invoice({ id: 'inv-julio', associateName: 'Julio Cesar de Moura' }),
        invoice({ id: 'inv-ronald', associateName: 'Ronald Alves Santana' }),
      ],
      chargeByExternalId: new Map(),
      reconciledInvoiceIds: new Set(),
    });

    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0]?.membershipInvoiceId, 'inv-julio');
    assert.equal(suggestions[0]?.confidence, 'medium');
  });

  it('sugere fatura em aberto paga no banco antes do vencimento, mesmo fora da janela de 5 dias', () => {
    const suggestions = buildInvoiceMatchSuggestions({
      lines: [
        {
          id: 'line-2',
          transactionDate: '2026-12-01',
          amountCents: 4182,
          description: 'PIX RECEBIDO - OUTRA IF · Pix recebido Padaria Central',
        },
      ],
      invoices: [
        invoice({
          id: 'inv-padaria',
          associateName: 'Padaria Central Ltda',
          amountCents: 4182,
          dueDate: '2026-12-10',
        }),
      ],
      chargeByExternalId: new Map(),
      reconciledInvoiceIds: new Set(),
    });

    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0]?.membershipInvoiceId, 'inv-padaria');
  });

  it('sugere fatura já quitada quando a data do pagamento no banco coincide', () => {
    const suggestions = buildInvoiceMatchSuggestions({
      lines: [
        {
          id: 'line-3',
          transactionDate: '2026-12-03',
          amountCents: 4182,
          description: 'PIX RECEBIDO - OUTRA IF · Pix recebido Padaria Central',
        },
      ],
      invoices: [
        invoice({
          id: 'inv-paga',
          associateName: 'Padaria Central Ltda',
          amountCents: 4182,
          status: 'paid',
          paidAt: '2026-12-03',
        }),
      ],
      chargeByExternalId: new Map(),
      reconciledInvoiceIds: new Set(),
    });

    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0]?.membershipInvoiceId, 'inv-paga');
  });

  it('não sugere de novo uma fatura que já foi conciliada', () => {
    const suggestions = buildInvoiceMatchSuggestions({
      lines: [
        {
          id: 'line-4',
          transactionDate: '2026-12-03',
          amountCents: 4182,
          description: 'PIX RECEBIDO · Padaria Central',
        },
      ],
      invoices: [
        invoice({
          id: 'inv-paga',
          associateName: 'Padaria Central Ltda',
          amountCents: 4182,
          status: 'paid',
          paidAt: '2026-12-03',
        }),
      ],
      chargeByExternalId: new Map(),
      reconciledInvoiceIds: new Set(['inv-paga']),
    });

    assert.equal(suggestions.length, 0);
  });

  it('sugere as três mensalidades em atraso quando um único Pix soma o total e traz o nome', () => {
    const suggestions = buildInvoiceMatchSuggestions({
      lines: [
        {
          id: 'line-grupo',
          transactionDate: '2026-12-15',
          amountCents: 3600,
          description: 'PIX RECEBIDO - OUTRA IF · Pix recebido Julio Cesar de Mour',
        },
      ],
      invoices: [
        invoice({
          id: 'inv-out',
          associateId: 'julio',
          associateName: 'Julio Cesar de Moura',
          billingPeriod: '2026-10',
          dueDate: '2026-10-10',
          status: 'overdue',
          amountCents: 1200,
        }),
        invoice({
          id: 'inv-nov',
          associateId: 'julio',
          associateName: 'Julio Cesar de Moura',
          billingPeriod: '2026-11',
          dueDate: '2026-11-10',
          status: 'overdue',
          amountCents: 1200,
        }),
        invoice({
          id: 'inv-dez',
          associateId: 'julio',
          associateName: 'Julio Cesar de Moura',
          billingPeriod: '2026-12',
          dueDate: '2026-12-10',
          status: 'overdue',
          amountCents: 1200,
        }),
        invoice({
          id: 'inv-outro',
          associateId: 'ronald',
          associateName: 'Ronald Alves Santana',
          amountCents: 1200,
          status: 'overdue',
        }),
      ],
      chargeByExternalId: new Map(),
      reconciledInvoiceIds: new Set(),
    });

    assert.equal(suggestions.length, 1);
    assert.deepEqual(suggestions[0]?.membershipInvoiceIds, ['inv-out', 'inv-nov', 'inv-dez']);
    assert.equal(suggestions[0]?.confidence, 'medium');
  });

  it('não sugere grupo quando a soma das mensalidades do associado não fecha com o Pix', () => {
    const suggestions = buildInvoiceMatchSuggestions({
      lines: [
        {
          id: 'line-parcial',
          transactionDate: '2026-12-15',
          amountCents: 3000,
          description: 'PIX RECEBIDO · Pix recebido Julio Cesar de Mour',
        },
      ],
      invoices: [
        invoice({
          id: 'inv-out',
          associateId: 'julio',
          associateName: 'Julio Cesar de Moura',
          amountCents: 1200,
          status: 'overdue',
          dueDate: '2026-10-10',
        }),
        invoice({
          id: 'inv-nov',
          associateId: 'julio',
          associateName: 'Julio Cesar de Moura',
          amountCents: 1200,
          status: 'overdue',
          dueDate: '2026-11-10',
        }),
      ],
      chargeByExternalId: new Map(),
      reconciledInvoiceIds: new Set(),
    });

    assert.equal(suggestions.length, 0);
  });
});

describe('assertInvoiceGroupFitsLine', () => {
  it('aceita três faturas do mesmo associado quando a soma fecha com o Pix', () => {
    assert.doesNotThrow(() =>
      assertInvoiceGroupFitsLine(3600, [
        { associateId: 'julio', amountCents: 1200 },
        { associateId: 'julio', amountCents: 1200 },
        { associateId: 'julio', amountCents: 1200 },
      ]),
    );
  });

  it('recusa o grupo quando a soma não fecha ou as faturas são de associados diferentes', () => {
    assert.throws(
      () =>
        assertInvoiceGroupFitsLine(3600, [
          { associateId: 'julio', amountCents: 1200 },
          { associateId: 'julio', amountCents: 1200 },
        ]),
      /soma/,
    );
    assert.throws(
      () =>
        assertInvoiceGroupFitsLine(2400, [
          { associateId: 'julio', amountCents: 1200 },
          { associateId: 'ronald', amountCents: 1200 },
        ]),
      /mesmo associado/,
    );
  });
});



