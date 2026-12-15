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

function baseDeps(overrides: Partial<ConsultationPaymentDeps>): ConsultationPaymentDeps {
  const record = makeRecord();
  return {
    getConsultation: async () => record,
    markPaid: async () => record,
    markCourtesy: async () => record,
    markCancelled: async () => record,
    createCashEntry: async () => {
      throw new Error('createCashEntry should not run');
    },
    cancelPix: async () => {},
    setCashEntryId: async () => record,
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
      setCashEntryId: async () => record,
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

  it('does not create cash when status is not pendente', async () => {
    const record = makeRecord({ paymentStatus: 'cancelada' });
    let cashCreates = 0;
    const deps = baseDeps({
      getConsultation: async () => record,
      createCashEntry: async () => {
        cashCreates += 1;
        return {
          id: 'cash-1',
          data: '15/12/2026',
          descricao: 'x',
          categoria: 'Consultas SPC',
          tipo: 'entrada',
          valor: 60,
          metodo_pagamento: 'dinheiro',
          status: 'confirmado',
        };
      },
    });

    await assert.rejects(
      () =>
        payConsultation(
          {
            tenantId: 'tenant-a',
            consultationId: 'c-1',
            body: { method: 'dinheiro', receivedCents: 6000 },
          },
          deps,
        ),
      (err: unknown) => {
        assert.ok(err instanceof ConsultationPaymentError);
        assert.equal(err.httpStatus, 409);
        return true;
      },
    );
    assert.equal(cashCreates, 0);
  });

  it('creates dinheiro cash entry only after markPaid succeeds', async () => {
    let cashCreates = 0;
    let markPaidCalls = 0;
    let state = makeRecord();

    const deps: ConsultationPaymentDeps = {
      getConsultation: async () => state,
      createCashEntry: async () => {
        cashCreates += 1;
        assert.equal(markPaidCalls, 1);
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
        markPaidCalls += 1;
        assert.equal(cashCreates, 0);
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
      setCashEntryId: async (_tenantId, _id, cashEntryId) => {
        state = { ...state, cashEntryId };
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
    assert.equal(markPaidCalls, 1);
  });

  it('creates dinheiro cash entry once and reuses on second pay when already pago', async () => {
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
      setCashEntryId: async (_tenantId, _id, cashEntryId) => {
        state = { ...state, cashEntryId };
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

  it('returns idempotent without new cash when webhook already marked pago', async () => {
    const record = makeRecord({
      paymentStatus: 'pago',
      paymentMethod: 'pix',
      receivedCents: 8000,
      cashEntryId: null,
    });
    let cashCreates = 0;
    const deps = baseDeps({
      getConsultation: async () => record,
      createCashEntry: async () => {
        cashCreates += 1;
        throw new Error('unexpected cash');
      },
      markPaid: async () => {
        throw new Error('markPaid should not run');
      },
    });

    const result = await payConsultation(
      {
        tenantId: 'tenant-a',
        consultationId: 'c-1',
        body: { method: 'dinheiro', receivedCents: 8000 },
      },
      deps,
    );
    assert.equal(result.paymentStatus, 'pago');
    assert.equal(cashCreates, 0);
  });

  it('does not create cash when markPaid fails for dinheiro', async () => {
    const record = makeRecord();
    let cashCreates = 0;
    const deps = baseDeps({
      getConsultation: async () => record,
      markPaid: async () => {
        throw new SpcAmountBelowCostError();
      },
      createCashEntry: async () => {
        cashCreates += 1;
        throw new Error('unexpected');
      },
    });

    await assert.rejects(() =>
      payConsultation(
        {
          tenantId: 'tenant-a',
          consultationId: 'c-1',
          body: { method: 'dinheiro', receivedCents: 100 },
        },
        deps,
      ),
    );
    assert.equal(cashCreates, 0);
  });

  it('cancels open PIX before dinheiro payment', async () => {
    let cancelCalled = false;
    let state = makeRecord({ pixExternalId: 'pix-123' });
    const deps: ConsultationPaymentDeps = {
      getConsultation: async () => state,
      cancelPix: async (_tenantId, pixExternalId) => {
        cancelCalled = true;
        assert.equal(pixExternalId, 'pix-123');
      },
      markPaid: async (input) => {
        state = {
          ...state,
          paymentStatus: 'pago',
          receivedCents: input.receivedCents,
          paymentMethod: input.paymentMethod,
          cashEntryId: input.cashEntryId,
        };
        return state;
      },
      setCashEntryId: async (_t, _id, cashEntryId) => {
        state = { ...state, cashEntryId };
        return state;
      },
      createCashEntry: async () => ({
        id: 'cash-1',
        data: '15/12/2026',
        descricao: 'x',
        categoria: 'Consultas SPC',
        tipo: 'entrada',
        valor: 60,
        metodo_pagamento: 'dinheiro',
        status: 'confirmado',
      }),
      markCourtesy: async () => state,
      markCancelled: async () => state,
    };

    await payConsultation(
      {
        tenantId: 'tenant-a',
        consultationId: 'c-1',
        body: { method: 'dinheiro', receivedCents: 6000 },
      },
      deps,
    );
    assert.equal(cancelCalled, true);
  });

  it('marks pix manual confirmation via pay endpoint', async () => {
    let state = makeRecord();
    const deps: ConsultationPaymentDeps = {
      getConsultation: async () => state,
      markPaid: async (input) => {
        assert.equal(input.paymentMethod, 'pix');
        state = {
          ...state,
          paymentStatus: 'pago',
          paymentMethod: 'pix',
          receivedCents: input.receivedCents,
        };
        return state;
      },
      createCashEntry: async () => {
        throw new Error('no cash for pix');
      },
      setCashEntryId: async () => state,
      markCourtesy: async () => state,
      markCancelled: async () => state,
      cancelPix: async () => {},
    };

    const result = await payConsultation(
      {
        tenantId: 'tenant-a',
        consultationId: 'c-1',
        body: { method: 'pix', receivedCents: 8000 },
      },
      deps,
    );
    assert.equal(result.paymentMethod, 'pix');
    assert.equal(result.paymentStatus, 'pago');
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
      setCashEntryId: async () => state,
    };

    const result = await courtesyConsultation(
      { tenantId: 'tenant-a', consultationId: 'c-1' },
      deps,
    );
    assert.equal(cancelCalled, true);
    assert.equal(result.paymentStatus, 'cortesia');
  });
});