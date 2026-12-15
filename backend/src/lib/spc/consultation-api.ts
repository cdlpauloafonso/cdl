import type { SpcConsultationRecord } from './consultations-repository.js';

export type SpcConsultationSummary = {
  id: string;
  tenantId: string;
  origin: 'balcao' | 'portal_associado';
  billingMode: 'avulsa' | 'faturada';
  productCode: string;
  productNameSnapshot: string;
  selectedInsumos: SpcConsultationRecord['selectedInsumos'];
  consumerType: SpcConsultationRecord['consumerType'];
  document: string;
  consumerName: string | null;
  protocol: string;
  protocolFormatted: string;
  paymentStatus: SpcConsultationRecord['paymentStatus'];
  salePriceCents: number;
  receivedCents: number;
  paymentMethod: SpcConsultationRecord['paymentMethod'];
  spcCostCents: number;
  spcCalledAt: string;
  spcSuccess: boolean;
  operatorUserId: string;
  cashEntryId: string | null;
  pixExternalId: string | null;
  pixIdempotencyKey: string | null;
  settlementStatus: SpcConsultationRecord['settlementStatus'];
  createdAt: string;
  updatedAt: string;
};

export function toConsultationSummary(record: SpcConsultationRecord): SpcConsultationSummary {
  return {
    id: record.id,
    tenantId: record.tenantId,
    origin: record.origin,
    billingMode: record.billingMode,
    productCode: record.productCode,
    productNameSnapshot: record.productNameSnapshot,
    selectedInsumos: record.selectedInsumos,
    consumerType: record.consumerType,
    document: record.document,
    consumerName: record.consumerName,
    protocol: record.protocol,
    protocolFormatted: record.protocolFormatted,
    paymentStatus: record.paymentStatus,
    salePriceCents: record.salePriceCents,
    receivedCents: record.receivedCents,
    paymentMethod: record.paymentMethod,
    spcCostCents: record.spcCostCents,
    spcCalledAt: record.spcCalledAt.toISOString(),
    spcSuccess: record.spcSuccess,
    operatorUserId: record.operatorUserId,
    cashEntryId: record.cashEntryId,
    pixExternalId: record.pixExternalId,
    pixIdempotencyKey: record.pixIdempotencyKey,
    settlementStatus: record.settlementStatus,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}