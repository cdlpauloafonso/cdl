import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeFinanceCategoryName, selectManagedFinanceCategories } from './transaction-repository.js';

describe('categorias gerenciadas', () => {
  it('normaliza o nome para cruzar a gestão com a transação', () => {
    assert.equal(normalizeFinanceCategoryName('  Atendimento   Balcão '), 'atendimento balcão');
  });

  it('mostra só as categorias da gestão e as subcategorias delas', () => {
    const selected = selectManagedFinanceCategories(
      ['Atendimento Balcão'],
      [
        { id: 'seed', name: 'Despesas', parentId: null, active: true },
        { id: 'seed-child', name: 'Aluguel', parentId: 'seed', active: true },
        { id: 'managed', name: 'Atendimento Balcão', parentId: null, active: true },
        { id: 'managed-child', name: 'Consulta', parentId: 'managed', active: true },
        { id: 'inactive', name: 'Atendimento Balcão', parentId: null, active: false },
      ],
    );
    assert.deepEqual(
      selected.map((item) => item.id),
      ['managed', 'managed-child'],
    );
  });
});
