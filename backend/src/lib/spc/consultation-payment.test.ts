import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SpcConsultationRecord } from './consultations-repository.js';
import {
  ConsultationPaymentError,
  courtesyConsultation,
  payConsultation,
  type ConsultationPaymentDeps,
} from './consultation-payment.js';
import { SPC_AMOUNT_BELOW_COST, SpcAmountBelowCostError } from './payment-rules.js';

function makeRecord(overrides?: Partial<SpcConsultationRecord>): SpcConsultationRecord {
  const now = new Date('2026-12-15T12:00:00.000Z');
  return {
    id: 'c-1',
    tenantId: 'tenant-a',
    origin: 'balcao',
    billingMode: 'avulsa',
    productCode: '325',
    productNameSnapshot: 'Consulta PF',
    selectedInsumos: [],
    consumerType: 'F',
    document: '12345678901',
    consumerName: 'Teste',
    protocol: '12',
    protocolFormatted: '1-2',
    paymentStatus: 'pendente',
    salePriceCents: 8000,
    receivedCents: 0,
    paymentMethod: null,
    spcCostCents: 5000,
    spcCalledAt: now,
    spcSuccess: true,
    operatorUserId: 'op-1',
    cashEntryId: null,
    pixExternalId: null,
    pixIdempotencyKey: null,
    settlementStatus: 'na',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('payConsultation', () => {
  it('rejects received below spc cost with SPC_AMOUNT_BELOW_COST', async () => {
    const record = makeRecord();
    const deps: ConsultationPaymentDeps = {
      getConsultation: async () => record,
      markPaid: async () => {
        throw new SpcAmountBelowCostError();
      },
      markCourtesy: async () => record,
      markCancelled: async () => record,
      createCashEntry: async () => {
        throw new Error('createCashEntry should not run');
      },
      cancelPix: async () => {},
    };

    await assert.rejects(
      () =>
        payConsultation(
          {
            tenantId: 'tenant-a',
            consultationId: 'c-1',
            body: { method: 'pix', receivedCents: record.spcCostCents - 1 },
          },
          deps,
        ),
      (err: unknown) => {
        assert.ok(err instanceof ConsultationPaymentError);
        assert.equal(err.code, SPC_AMOUNT_BELOW_COST);
        assert.equal(err.httpStatus, 400);
        return true;
      },
    );
  });

  it('creates dinheiro cash entry once and reuses on second pay', async () => {
    let cashCreates = 0;
    let state = makeRecord();

    const deps: ConsultationPaymentDeps = {
      getConsultation: async () => state,
      createCashEntry: async () => {
        cashCreates += 1;
        return {
          id: 'cash-1',
          data: '15/12/2026',
          descricao: 'Consulta SPC protocolo 1-2',
          categoria: 'Consultas SPC',
          tipo: 'entrada',
          valor: 60,
          metodo_pagamento: 'dinheiro',
          status: 'confirmado',
        };
      },
      markPaid: async (input) => {
        if (state.paymentStatus === 'pago') {
          return state;
        }
        state = {
          ...state,
          paymentStatus: 'pago',
          receivedCents: input.receivedCents,
          paymentMethod: input.paymentMethod,
          cashEntryId: input.cashEntryId ?? null,
          settlementStatus: input.settlementStatus ?? 'na',
        };
        return state;
      },
      markCourtesy: async () => state,
      markCancelled: async () => state,
      cancelPix: async () => {},
    };

    const body = { method: 'dinheiro' as const, receivedCents: 6000 };

    const first = await payConsultation(
      { tenantId: 'tenant-a', consultationId: 'c-1', body },
      deps,
    );
    assert.equal(first.cashEntryId, 'cash-1');
    assert.equal(cashCreates, 1);

    const second = await payConsultation(
      { tenantId: 'tenant-a', consultationId: 'c-1', body },
      deps,
    );
    assert.equal(second.paymentStatus, 'pago');
    assert.equal(cashCreates, 1);
  });
});

describe('courtesyConsultation', () => {
  it('cancels open PIX before marking cortesia', async () => {
    const record = makeRecord({ pixExternalId: 'pix-ext-99' });
    let cancelCalled = false;
    let state = record;

    const deps: ConsultationPaymentDeps = {
      getConsultation: async () => state,
      cancelPix: async (_tenantId, pixExternalId) => {
        cancelCalled = true;
        assert.equal(pixExternalId, 'pix-ext-99');
      },
      markCourtesy: async () => {
        state = { ...state, paymentStatus: 'cortesia', receivedCents: 0, pixExternalId: null };
        return state;
      },
      markPaid: async () => state,
      markCancelled: async () => state,
      createCashEntry: async () => {
        throw new Error('unexpected createCashEntry');
      },
    };

    const result = await courtesyConsultation(
      { tenantId: 'tenant-a', consultationId: 'c-1' },
      deps,
    );
    assert.equal(cancelCalled, true);
    assert.equal(result.paymentStatus, 'cortesia');
  });
});