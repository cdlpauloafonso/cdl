import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapSicoobExtratoToStatementLines, parseSicoobExtratoPeriod } from './extrato.js';

describe('parseSicoobExtratoPeriod', () => {
  it('aceita mês e ano válidos', () => {
    assert.deepEqual(parseSicoobExtratoPeriod(11, 2026), { mes: 11, ano: 2026 });
  });

  it('rejeita mês fora de 1-12', () => {
    assert.throws(() => parseSicoobExtratoPeriod(13, 2026), /mês/i);
  });
});

describe('mapSicoobExtratoToStatementLines', () => {
  it('converte créditos e inclui CPF/CNPJ na descrição', () => {
    const lines = mapSicoobExtratoToStatementLines({
      transacoes: [
        {
          transactionId: 'abc',
          tipo: 'CREDITO',
          valor: 12,
          data: '2026-11-30T12:00:00',
          descricao: 'PIX RECEBIDO',
          numeroDocumento: '123',
          cpfCnpj: '12345678000190',
          descInfComplementar: 'Julio Cesar',
        },
        {
          transactionId: 'deb',
          tipo: 'DEBITO',
          valor: 40.92,
          data: '2026-11-30',
          descricao: 'TARIFA',
        },
      ],
    });

    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.amountCents, 1200);
    assert.equal(lines[0]?.transactionDate, '2026-11-30');
    assert.equal(lines[0]?.bankReference, 'abc');
    assert.match(lines[0]?.description ?? '', /PIX RECEBIDO/);
    assert.match(lines[0]?.description ?? '', /12345678000190/);
    assert.match(lines[0]?.description ?? '', /Julio Cesar/);
  });
});
