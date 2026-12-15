import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSaleNotBelowCost,
  balconyProductCreateSchema,
  optionalInsumoSchema,
  SPC_SALE_BELOW_COST,
} from './balcony-products-store.js';

describe('balcony product pricing validation', () => {
  it('accepts product when salePriceCents equals costCents', () => {
    const parsed = balconyProductCreateSchema.safeParse({
      productCode: '325',
      name: 'SPC Maxi',
      consumerTypes: ['F'],
      salePriceCents: 5000,
      costCents: 5000,
      optionalInsumos: [],
    });
    assert.equal(parsed.success, true);
  });

  it('rejects product when salePriceCents is below costCents', () => {
    const parsed = balconyProductCreateSchema.safeParse({
      productCode: '325',
      name: 'SPC Maxi',
      consumerTypes: ['F'],
      salePriceCents: 4999,
      costCents: 5000,
    });
    assert.equal(parsed.success, false);
    if (!parsed.success) {
      assert.ok(parsed.error.issues.some((i) => i.message === SPC_SALE_BELOW_COST));
    }
  });

  it('requires costCents on create', () => {
    const parsed = balconyProductCreateSchema.safeParse({
      productCode: '325',
      name: 'SPC Maxi',
      consumerTypes: ['F'],
      salePriceCents: 8000,
    });
    assert.equal(parsed.success, false);
  });

  it('rejects insumo when sale is below cost', () => {
    const parsed = optionalInsumoSchema.safeParse({
      codigo: 1,
      nome: 'Extra',
      salePriceCents: 100,
      costCents: 200,
    });
    assert.equal(parsed.success, false);
    if (!parsed.success) {
      assert.ok(parsed.error.issues.some((i) => i.message === SPC_SALE_BELOW_COST));
    }
  });

  it('accepts insumo when sale >= cost', () => {
    const parsed = optionalInsumoSchema.safeParse({
      codigo: 1,
      nome: 'Extra',
      salePriceCents: 250,
      costCents: 200,
    });
    assert.equal(parsed.success, true);
  });

  it('assertSaleNotBelowCost throws below cost', () => {
    assert.throws(() => assertSaleNotBelowCost(100, 101), /SPC_SALE_BELOW_COST/);
  });
});