import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpcExternalReference,
  parseSpcExternalReference,
} from '../asaas/types.js';
import { buildSpcPixTxId } from './pix-payment.js';

describe('SPC PIX external reference', () => {
  it('builds cdl:spc:{consultationId}', () => {
    assert.equal(buildSpcExternalReference('abc-123'), 'cdl:spc:abc-123');
  });

  it('parses valid consultation id', () => {
    assert.equal(parseSpcExternalReference('cdl:spc:abc-123'), 'abc-123');
  });

  it('rejects billing and inscription refs', () => {
    assert.equal(parseSpcExternalReference('cdl:billing:tenant:inv'), null);
    assert.equal(parseSpcExternalReference('cdl:inscription:camp:ins'), null);
    assert.equal(parseSpcExternalReference(''), null);
    assert.equal(parseSpcExternalReference('cdl:spc:'), null);
  });
});

describe('buildSpcPixTxId', () => {
  it('returns 26–35 alphanumeric chars', () => {
    const txid = buildSpcPixTxId('cdl-paulo-afonso', '550e8400-e29b-41d4-a716-446655440000');
    assert.match(txid, /^[a-zA-Z0-9]{26,35}$/);
    assert.equal(buildSpcPixTxId('t', 'id'), buildSpcPixTxId('t', 'id'));
  });
});