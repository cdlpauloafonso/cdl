import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateConsultationsReportTotals,
  type SpcConsultationRecord,
} from './consultations-repository.js';

const baseRecord = (overrides: Partial<SpcConsultationRecord>): SpcConsultationRecord => ({
  id: 'c1',
  tenantId: 't1',
  origin: 'balcao',
  billingMode: 'avulsa',
  productCode: 'P1',
  productNameSnapshot: 'Produto',
  selectedInsumos: [],
  consumerType: 'F',
  document: '12345678901',
  consumerName: null,
  protocol: '1',
  protocolFormatted: '1',
  paymentStatus: 'pendente',
  salePriceCents: 1000,
  receivedCents: 0,
  paymentMethod: null,
  spcCostCents: 500,
  spcCalledAt: new Date('2026-01-01T12:00:00.000Z'),
  spcSuccess: true,
  operatorUserId: 'op1',
  cashEntryId: null,
  pixExternalId: null,
  pixIdempotencyKey: null,
  settlementStatus: 'na',
  createdAt: new Date('2026-01-01T12:00:00.000Z'),
  updatedAt: new Date('2026-01-01T12:00:00.000Z'),
  ...overrides,
});

describe('aggregateConsultationsReportTotals', () => {
  it('returns zero totals for empty list', () => {
    const totals = aggregateConsultationsReportTotals([]);
    assert.equal(totals.count, 0);
    assert.equal(totals.receivedCentsSum, 0);
    assert.equal(totals.spcCostCentsSum, 0);
    assert.equal(totals.byStatus.pago.count, 0);
    assert.equal(totals.byStatus.cortesia.spcCostCentsSum, 0);
  });

  it('sums revenue, cost and buckets by payment status', () => {
    const totals = aggregateConsultationsReportTotals([
      baseRecord({ id: 'a', paymentStatus: 'pago', receivedCents: 1500, spcCostCents: 600 }),
      baseRecord({ id: 'b', paymentStatus: 'cortesia', receivedCents: 0, spcCostCents: 400 }),
      baseRecord({ id: 'c', paymentStatus: 'pendente', receivedCents: 0, spcCostCents: 300 }),
    ]);

    assert.equal(totals.count, 3);
    assert.equal(totals.receivedCentsSum, 1500);
    assert.equal(totals.spcCostCentsSum, 1300);
    assert.equal(totals.byStatus.pago.count, 1);
    assert.equal(totals.byStatus.pago.receivedCentsSum, 1500);
    assert.equal(totals.byStatus.cortesia.count, 1);
    assert.equal(totals.byStatus.cortesia.spcCostCentsSum, 400);
    assert.equal(totals.byStatus.pendente.count, 1);
    assert.equal(totals.byStatus.cancelada.count, 0);
  });
});