import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SpcBalconyProduct } from './balcony-products-store.js';
import type { SpcConsultationRecord } from './consultations-repository.js';
import type { SpcRuntimeConfig } from './integration-store.js';
import {
  buildConsultationDetailResponse,
  executeBalconyConsultation,
  type ExecuteBalconyConsultationDeps,
} from './execute-consultation.js';

const runtime: Pick<SpcRuntimeConfig, 'environment' | 'username' | 'password'> & { enabled: boolean } =
  {
    environment: 'homolog',
    enabled: true,
    username: 'ws-user',
    password: 'ws-pass',
  };

const product: SpcBalconyProduct = {
  id: 'prod-1',
  tenantId: 'tenant-a',
  productCode: '325',
  name: 'Consulta PF',
  consumerTypes: ['F'],
  salePriceCents: 1500,
  costCents: 900,
  optionalInsumos: [
    { codigo: 5180, nome: 'Score', salePriceCents: 500, costCents: 300 },
  ],
  active: true,
  createdAt: null,
  updatedAt: null,
};

const spcFixture = {
  result: {
    return_object: {
      resultado: {
        protocolo: { numero: '1', digito: '2', protocoloFormatado: '1-2' },
        consumidor: {
          consumidorPessoaFisica: { nome: 'Teste' },
        },
      },
    },
  },
};

function makeRecord(id: string): SpcConsultationRecord {
  const now = new Date('2026-12-15T12:00:00.000Z');
  return {
    id,
    tenantId: 'tenant-a',
    origin: 'balcao',
    billingMode: 'avulsa',
    productCode: product.productCode,
    productNameSnapshot: product.name,
    selectedInsumos: [],
    consumerType: 'F',
    document: '12345678901',
    consumerName: 'Teste',
    protocol: '12',
    protocolFormatted: '1-2',
    paymentStatus: 'pendente',
    salePriceCents: product.salePriceCents,
    receivedCents: 0,
    paymentMethod: null,
    spcCostCents: product.costCents,
    spcCalledAt: now,
    spcSuccess: true,
    operatorUserId: 'op-1',
    cashEntryId: null,
    pixExternalId: null,
    pixIdempotencyKey: null,
    settlementStatus: 'na',
    createdAt: now,
    updatedAt: now,
  };
}

describe('executeBalconyConsultation', () => {
  it('two POSTs with the same document create distinct consultation ids', async () => {
    let callCount = 0;
    const deps: ExecuteBalconyConsultationDeps = {
      getProduct: async () => product,
      getRuntimeConfig: async () => runtime,
      runConsulta: async () => spcFixture,
      createRecord: async () => makeRecord(`c-${++callCount}`),
    };

    const body = {
      productId: product.id,
      consumerType: 'F' as const,
      document: '123.456.789-01',
      selectedInsumoCodigos: [] as number[],
    };

    const first = await executeBalconyConsultation(
      { tenantId: 'tenant-a', operatorUserId: 'op-1', body },
      deps,
    );
    const second = await executeBalconyConsultation(
      { tenantId: 'tenant-a', operatorUserId: 'op-1', body },
      deps,
    );

    assert.notEqual(first.consultation.id, second.consultation.id);
    assert.equal(first.consultation.document, '12345678901');
    assert.equal(second.consultation.document, '12345678901');
    assert.equal(callCount, 2);
    assert.deepEqual(first.result, spcFixture);
    assert.deepEqual(second.result, spcFixture);
  });

  it('persists failed SPC attempt with spcSuccess false and zero cost', async () => {
    let captured: Parameters<ExecuteBalconyConsultationDeps['createRecord']>[0] | null = null;
    const deps: ExecuteBalconyConsultationDeps = {
      getProduct: async () => product,
      getRuntimeConfig: async () => runtime,
      runConsulta: async () => {
        throw new Error('SPC down');
      },
      createRecord: async (input) => {
        captured = input;
        const base = makeRecord('failed-1');
        return {
          ...base,
          spcSuccess: input.spcSuccess,
          spcCostCents: input.spcCostCents,
          protocol: input.protocol,
          protocolFormatted: input.protocolFormatted,
          consumerName: input.consumerName ?? null,
        };
      },
    };

    const out = await executeBalconyConsultation(
      {
        tenantId: 'tenant-a',
        operatorUserId: 'op-1',
        body: {
          productId: product.id,
          consumerType: 'F',
          document: '12345678901',
          selectedInsumoCodigos: [],
        },
      },
      deps,
    );

    assert.equal(out.result, null);
    assert.equal(captured?.spcSuccess, false);
    assert.equal(captured?.spcCostCents, 0);
    assert.equal(out.consultation.paymentStatus, 'pendente');
  });
});

describe('buildConsultationDetailResponse', () => {
  it('does not include SPC result payload', () => {
    const payload = buildConsultationDetailResponse(makeRecord('detail-1'));
    assert.ok('consultation' in payload);
    assert.equal('result' in payload, false);
    assert.equal(payload.consultation.id, 'detail-1');
  });
});