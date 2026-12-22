import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  decodeOfxBuffer,
  parseOfxContent,
  parseOfxStatement,
} from './ofx-parser.js';

const SICOOB_SNIPPET = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:USASCII
CHARSET:1252
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<BANKACCTFROM>
<BANKID>756</BANKID>
<ACCTID>280001-2</ACCTID>
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT</TRNTYPE>
<DTPOSTED>20261130120000[-3:BRT]</DTPOSTED>
<TRNAMT>12.00</TRNAMT>
<FITID>2026113012001</FITID>
<CHECKNUM>0</CHECKNUM>
<MEMO>PIX RECEBIDO - OUTRA IF</MEMO>
<NAME>Pix recebido Julio Cesar de Mour</NAME>
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT</TRNTYPE>
<DTPOSTED>20261130120000[-3:BRT]</DTPOSTED>
<TRNAMT>-40.92</TRNAMT>
<FITID>2026113040921</FITID>
<MEMO>TARIFA COBRANÇA</MEMO>
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT</TRNTYPE>
<DTPOSTED>20261130120000[-3:BRT]</DTPOSTED>
<TRNAMT>171.34</TRNAMT>
<FITID>20261130171341</FITID>
<CHECKNUM>686141</CHECKNUM>
<MEMO>CRÉD.LIQUIDAÇÃO COBRANÇA</MEMO>
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;

function encodeWindows1252(text: string): Buffer {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code <= 0xff) bytes.push(code);
    else throw new Error(`Caractere fora de Latin-1 no fixture: ${ch}`);
  }
  return Buffer.from(bytes);
}

describe('decodeOfxBuffer', () => {
  it('lê OFX Sicoob em Windows-1252 sem corromper acentos', () => {
    const decoded = decodeOfxBuffer(encodeWindows1252(SICOOB_SNIPPET));
    assert.match(decoded, /CRÉD\.LIQUIDAÇÃO COBRANÇA/);
    assert.match(decoded, /TARIFA COBRANÇA/);
  });
});

describe('parseOfxStatement', () => {
  it('extrai o banco 756 do extrato Sicoob', () => {
    const statement = parseOfxStatement(SICOOB_SNIPPET);
    assert.equal(statement.bankCode, '756');
    assert.equal(statement.accountId, '280001-2');
  });

  it('junta MEMO e NAME para o Pix recebido', () => {
    const statement = parseOfxStatement(SICOOB_SNIPPET);
    const pix = statement.lines.find((line) => line.amountCents === 1200);
    assert.ok(pix);
    assert.match(pix.description, /PIX RECEBIDO - OUTRA IF/);
    assert.match(pix.description, /Julio Cesar de Mour/);
  });

  it('usa CHECKNUM de liquidação como referência extra', () => {
    const statement = parseOfxStatement(SICOOB_SNIPPET);
    const boleto = statement.lines.find((line) => line.amountCents === 17134);
    assert.ok(boleto);
    assert.equal(boleto.bankReference, '20261130171341');
    assert.equal(boleto.externalReference, '686141');
  });

  it('separa crédito e débito do OFX Sicoob', () => {
    const lines = parseOfxContent(SICOOB_SNIPPET);
    assert.equal(lines.length, 3);
    const tarifa = lines.find((line) => line.amountCents === 4092);
    const pix = lines.find((line) => line.amountCents === 1200);
    assert.equal(tarifa?.direction, 'debit');
    assert.equal(pix?.direction, 'credit');
    assert.equal(lines.every((line) => line.amountCents > 0), true);
  });

  it('trata débito com valor positivo como saída', () => {
    const lines = parseOfxContent(`
<STMTTRN>
<TRNTYPE>DEBIT</TRNTYPE>
<DTPOSTED>20261201120000[-3:BRT]</DTPOSTED>
<TRNAMT>40.92</TRNAMT>
<FITID>tarifa-positiva</FITID>
<MEMO>TARIFA COBRANÇA</MEMO>
</STMTTRN>
`);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.direction, 'debit');
    assert.equal(lines[0]?.amountCents, 4092);
  });
});

describe('extrato OFX real da CDL', () => {
  const fileName = 'extrato-conta-corrente-ofx-money_202612_20261221112059.ofx';
  const candidates = [
    join(process.cwd(), '..', '..', 'Modelos', fileName),
    join(process.cwd(), '..', 'Modelos', fileName),
    join(process.cwd(), 'Modelos', fileName),
  ];
  const samplePath = candidates.find((path) => existsSync(path)) ?? candidates[0]!;

  it('lê o arquivo Sicoob de novembro/2026 com 76 créditos', (t) => {
    if (!existsSync(samplePath)) {
      t.skip('Arquivo OFX da CDL não está no workspace.');
      return;
    }
    const decoded = decodeOfxBuffer(readFileSync(samplePath));
    const statement = parseOfxStatement(decoded);
    assert.equal(statement.bankCode, '756');
    assert.equal(statement.lines.filter((line) => line.direction === 'credit').length, 76);
    assert.equal(statement.lines.filter((line) => line.direction === 'debit').length, 52);
    assert.match(decoded, /CRÉD\.LIQUIDAÇÃO COBRANÇA/);
    const pix = statement.lines.find((line) => /PIX RECEBIDO/i.test(line.description));
    assert.ok(pix);
    assert.match(pix.description, /Pix recebido/i);
  });
});
