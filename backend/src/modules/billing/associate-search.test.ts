import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchesAssociateSearch } from './associate-search.js';

describe('matchesAssociateSearch', () => {
  it('matches a partial associate name', () => {
    assert.equal(
      matchesAssociateSearch('cant', { names: ['CANTINHO DE RECUPERACAO'], cnpj: '12.345.678/0001-90' }),
      true,
    );
  });

  it('matches CNPJ with or without punctuation', () => {
    assert.equal(
      matchesAssociateSearch('12345678', { names: ['Empresa A'], cnpj: '12.345.678/0001-90' }),
      true,
    );
    assert.equal(
      matchesAssociateSearch('12.345.678/0001-90', { names: ['Empresa A'], cnpj: '12345678000190' }),
      true,
    );
  });

  it('rejects a different name and CNPJ', () => {
    assert.equal(
      matchesAssociateSearch('outra', { names: ['Empresa A'], cnpj: '12.345.678/0001-90' }),
      false,
    );
  });
});
