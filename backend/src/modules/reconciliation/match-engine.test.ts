import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { collectLineMatchReferences } from './match-engine.js';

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
