import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractConsultationSummary } from './summary.js';

const pfFixture = {
  result: {
    return_object: {
      resultado: {
        protocolo: {
          numero: '123456',
          digito: '7',
          protocoloFormatado: '123456-7',
        },
        consumidor: {
          consumidorPessoaFisica: {
            nome: 'Maria da Silva',
          },
        },
      },
    },
  },
};

describe('extractConsultationSummary', () => {
  it('extracts protocol and PF consumer name from minimal JSON', () => {
    const summary = extractConsultationSummary(pfFixture);
    assert.equal(summary.protocol, '1234567');
    assert.equal(summary.protocolFormatted, '123456-7');
    assert.equal(summary.consumerName, 'Maria da Silva');
  });

  it('returns consumerName null when name is absent', () => {
    const withoutName = {
      result: {
        return_object: {
          resultado: {
            protocolo: {
              numero: '999',
              digito: '1',
              protocoloFormatado: '999-1',
            },
            consumidor: {},
          },
        },
      },
    };
    const summary = extractConsultationSummary(withoutName);
    assert.equal(summary.protocol, '9991');
    assert.equal(summary.protocolFormatted, '999-1');
    assert.equal(summary.consumerName, null);
  });
});