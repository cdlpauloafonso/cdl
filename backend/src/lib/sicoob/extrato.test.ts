import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapSicoobExtratoToStatementLines,
  parseSicoobExtratoPeriod,
  sicoobImportFileName,
  sicoobMonthFileName,
  splitSicoobExtratoRange,
} from './extrato.js';

describe('parseSicoobExtratoPeriod', () => {
  it('aceita mês e ano válidos', () => {
    assert.deepEqual(parseSicoobExtratoPeriod(11, 2026), { mes: 11, ano: 2026 });
  });

  it('rejeita mês fora de 1-12', () => {
    assert.throws(() => parseSicoobExtratoPeriod(13, 2026), /mês/i);
  });
});

describe('splitSicoobExtratoRange', () => {
  it('consulta um único dia', () => {
    assert.deepEqual(splitSicoobExtratoRange('2026-12-15', '2026-12-15'), [
      { mes: 12, ano: 2026, diaInicial: 15, diaFinal: 15 },
    ]);
  });

  it('parte um período que atravessa o mês, porque o Sicoob consulta um mês por vez', () => {
    assert.deepEqual(splitSicoobExtratoRange('2026-11-28', '2026-12-03'), [
      { mes: 11, ano: 2026, diaInicial: 28, diaFinal: 30 },
      { mes: 12, ano: 2026, diaInicial: 1, diaFinal: 3 },
    ]);
  });

  it('rejeita período invertido', () => {
    assert.throws(() => splitSicoobExtratoRange('2026-12-10', '2026-12-01'), /período/i);
  });
});

describe('sicoobImportFileName', () => {
  it('usa o mesmo nome do mês quando o período cobre o mês inteiro', () => {
    assert.equal(sicoobMonthFileName(12, 2026), 'sicoob-extrato-2026-12');
    assert.equal(sicoobImportFileName('2026-12-01', '2026-12-31'), 'sicoob-extrato-2026-12');
  });

  it('mantém o intervalo quando a busca é de um dia ou de parte do mês', () => {
    assert.equal(sicoobImportFileName('2026-12-15', '2026-12-15'), 'sicoob-extrato-2026-12-15');
    assert.equal(sicoobImportFileName('2026-12-01', '2026-12-10'), 'sicoob-extrato-2026-12-01-a-2026-12-10');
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

    const credit = lines.find((line) => line.bankReference === 'abc');
    assert.equal(credit?.amountCents, 1200);
    assert.equal(credit?.direction, 'credit');
    assert.equal(credit?.transactionDate, '2026-11-30');
    assert.match(credit?.description ?? '', /PIX RECEBIDO/);
    assert.match(credit?.description ?? '', /12345678000190/);
    assert.match(credit?.description ?? '', /Julio Cesar/);
  });

  it('marca débito mesmo quando o Sicoob manda o valor positivo', () => {
    const lines = mapSicoobExtratoToStatementLines({
      transacoes: [
        {
          transactionId: 'deb',
          tipo: 'DEBITO',
          valor: 40.92,
          data: '2026-11-30',
          descricao: 'TARIFA COBRANÇA',
        },
        {
          transactionId: 'pix',
          tipo: 'DEBITO',
          valor: '250.00',
          data: '2026-11-30',
          descricao: 'TRANSF.REALIZADA PIX SICOOB',
        },
      ],
    });

    assert.equal(lines.length, 2);
    assert.equal(lines.every((line) => line.direction === 'debit'), true);
    assert.equal(lines[0]?.amountCents, 4092);
    assert.equal(lines[1]?.amountCents, 25000);
  });

  it('não trata valor positivo sem tipo como crédito', () => {
    const lines = mapSicoobExtratoToStatementLines({
      transacoes: [
        {
          transactionId: 'sem-tipo',
          valor: 250,
          data: '2026-11-30',
          descricao: 'LANCAMENTO SEM TIPO',
        },
      ],
    });

    assert.equal(lines.length, 0);
  });

  it('lê o tipo quando a API usa tipoTransacao', () => {
    const lines = mapSicoobExtratoToStatementLines({
      transacoes: [
        {
          transactionId: 'deb',
          tipoTransacao: 'DEBITO',
          valor: 99,
          data: '2026-12-01',
          descricao: 'TARIFA',
        } as { transactionId: string; tipoTransacao: string; valor: number; data: string; descricao: string },
      ],
    });

    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.direction, 'debit');
    assert.equal(lines[0]?.amountCents, 9900);
  });
});
