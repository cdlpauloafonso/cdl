import type {
  Prisma,
  SpcConsultation as SpcConsultationRow,
  SpcConsultationPaymentMethod,
  SpcConsultationPaymentStatus,
  SpcConsumerType,
} from '@prisma/client';
import { prisma } from '../prisma.js';
import { assertReceivableAmount } from './payment-rules.js';
import { resolvePaymentStatusMark } from './consultation-status.js';
import type { SpcConsumerType as SpcConsumerTypeDomain, SpcPaymentMethod, SpcPaymentStatus } from './types.js';

export type SpcSelectedInsumoSnapshot = {
  codigo: string;
  nome: string;
  salePriceCents: number;
  costCents: number;
};

export type SpcConsultationRecord = {
  id: string;
  tenantId: string;
  origin: 'balcao' | 'portal_associado';
  billingMode: 'avulsa' | 'faturada';
  productCode: string;
  productNameSnapshot: string;
  selectedInsumos: SpcSelectedInsumoSnapshot[];
  consumerType: SpcConsumerTypeDomain;
  document: string;
  consumerName: string | null;
  protocol: string;
  protocolFormatted: string;
  paymentStatus: SpcPaymentStatus;
  salePriceCents: number;
  receivedCents: number;
  paymentMethod: SpcPaymentMethod | null;
  spcCostCents: number;
  spcCalledAt: Date;
  spcSuccess: boolean;
  operatorUserId: string;
  cashEntryId: string | null;
  pixExternalId: string | null;
  pixIdempotencyKey: string | null;
  settlementStatus: 'na' | 'pending_manual' | 'settled';
  createdAt: Date;
  updatedAt: Date;
};

function parseSelectedInsumos(value: Prisma.JsonValue): SpcSelectedInsumoSnapshot[] {
  if (!Array.isArray(value)) return [];
  return value as SpcSelectedInsumoSnapshot[];
}

function toPaymentMethod(
  value: SpcConsultationPaymentMethod | null,
): SpcPaymentMethod | null {
  if (value === null) return null;
  switch (value) {
    case 'pix':
    case 'dinheiro':
    case 'cartao_maquina':
      return value;
    default: {
      const _exhaustive: never = value;
      return _exhaustive;
    }
  }
}

function toPrismaPaymentMethod(
  method: SpcPaymentMethod,
): SpcConsultationPaymentMethod {
  switch (method) {
    case 'pix':
    case 'dinheiro':
    case 'cartao_maquina':
      return method;
    default: {
      const _exhaustive: never = method;
      return _exhaustive;
    }
  }
}

function toPaymentStatus(value: SpcConsultationPaymentStatus): SpcPaymentStatus {
  switch (value) {
    case 'pendente':
    case 'pago':
    case 'cortesia':
    case 'cancelada':
      return value;
    default: {
      const _exhaustive: never = value;
      return _exhaustive;
    }
  }
}

function toConsumerType(value: SpcConsumerType): SpcConsumerTypeDomain {
  switch (value) {
    case 'F':
    case 'J':
      return value;
    default: {
      const _exhaustive: never = value;
      return _exhaustive;
    }
  }
}

function toRecord(row: SpcConsultationRow): SpcConsultationRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    origin: row.origin,
    billingMode: row.billingMode,
    productCode: row.productCode,
    productNameSnapshot: row.productNameSnapshot,
    selectedInsumos: parseSelectedInsumos(row.selectedInsumos),
    consumerType: toConsumerType(row.consumerType),
    document: row.document,
    consumerName: row.consumerName,
    protocol: row.protocol,
    protocolFormatted: row.protocolFormatted,
    paymentStatus: toPaymentStatus(row.paymentStatus),
    salePriceCents: row.salePriceCents,
    receivedCents: row.receivedCents,
    paymentMethod: toPaymentMethod(row.paymentMethod),
    spcCostCents: row.spcCostCents,
    spcCalledAt: row.spcCalledAt,
    spcSuccess: row.spcSuccess,
    operatorUserId: row.operatorUserId,
    cashEntryId: row.cashEntryId,
    pixExternalId: row.pixExternalId,
    pixIdempotencyKey: row.pixIdempotencyKey,
    settlementStatus: row.settlementStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export type CreateSpcConsultationInput = {
  tenantId: string;
  productCode: string;
  productNameSnapshot: string;
  selectedInsumos?: SpcSelectedInsumoSnapshot[];
  consumerType: SpcConsumerTypeDomain;
  document: string;
  consumerName?: string | null;
  protocol: string;
  protocolFormatted: string;
  salePriceCents: number;
  spcCostCents: number;
  spcCalledAt: Date;
  spcSuccess: boolean;
  operatorUserId: string;
  origin?: 'balcao' | 'portal_associado';
  billingMode?: 'avulsa' | 'faturada';
  settlementStatus?: 'na' | 'pending_manual' | 'settled';
};

export async function createConsultation(
  input: CreateSpcConsultationInput,
): Promise<SpcConsultationRecord> {
  const row = await prisma.spcConsultation.create({
    data: {
      tenantId: input.tenantId,
      origin: input.origin,
      billingMode: input.billingMode,
      productCode: input.productCode,
      productNameSnapshot: input.productNameSnapshot,
      selectedInsumos: (input.selectedInsumos ?? []) as Prisma.InputJsonValue,
      consumerType: input.consumerType,
      document: input.document,
      consumerName: input.consumerName ?? null,
      protocol: input.protocol,
      protocolFormatted: input.protocolFormatted,
      salePriceCents: input.salePriceCents,
      spcCostCents: input.spcCostCents,
      spcCalledAt: input.spcCalledAt,
      spcSuccess: input.spcSuccess,
      operatorUserId: input.operatorUserId,
      settlementStatus: input.settlementStatus,
      paymentStatus: 'pendente',
      receivedCents: 0,
    },
  });
  return toRecord(row);
}

export async function getConsultation(
  tenantId: string,
  id: string,
): Promise<SpcConsultationRecord | null> {
  const row = await prisma.spcConsultation.findFirst({ where: { id, tenantId } });
  return row ? toRecord(row) : null;
}

export type ListSpcConsultationsFilters = {
  paymentStatus?: SpcPaymentStatus;
  operatorUserId?: string;
  productCode?: string;
  createdFrom?: Date;
  createdTo?: Date;
  take?: number;
};

export async function listConsultations(
  tenantId: string,
  filters?: ListSpcConsultationsFilters,
): Promise<SpcConsultationRecord[]> {
  const rows = await prisma.spcConsultation.findMany({
    where: {
      tenantId,
      ...(filters?.paymentStatus ? { paymentStatus: filters.paymentStatus } : {}),
      ...(filters?.operatorUserId ? { operatorUserId: filters.operatorUserId } : {}),
      ...(filters?.productCode ? { productCode: filters.productCode } : {}),
      ...(filters?.createdFrom || filters?.createdTo
        ? {
            createdAt: {
              ...(filters.createdFrom ? { gte: filters.createdFrom } : {}),
              ...(filters.createdTo ? { lte: filters.createdTo } : {}),
            },
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    ...(filters?.take ? { take: filters.take } : {}),
  });
  return rows.map(toRecord);
}

export type MarkPaidInput = {
  tenantId: string;
  id: string;
  receivedCents: number;
  paymentMethod: SpcPaymentMethod;
  cashEntryId?: string | null;
  pixExternalId?: string | null;
  settlementStatus?: 'na' | 'pending_manual' | 'settled';
};

export async function markPaid(input: MarkPaidInput): Promise<SpcConsultationRecord> {
  const existing = await prisma.spcConsultation.findFirst({
    where: { id: input.id, tenantId: input.tenantId },
  });
  if (!existing) {
    throw new Error('SPC consultation not found');
  }

  const current = toPaymentStatus(existing.paymentStatus);
  const resolution = resolvePaymentStatusMark(current, 'pago');
  if (resolution.action === 'noop') {
    return toRecord(existing);
  }

  assertReceivableAmount({
    status: 'pago',
    salePriceCents: existing.salePriceCents,
    receivedCents: input.receivedCents,
    spcCostCents: existing.spcCostCents,
  });

  const row = await prisma.spcConsultation.update({
    where: { id: existing.id },
    data: {
      paymentStatus: 'pago',
      receivedCents: input.receivedCents,
      paymentMethod: toPrismaPaymentMethod(input.paymentMethod),
      cashEntryId: input.cashEntryId ?? null,
      pixExternalId: input.pixExternalId ?? existing.pixExternalId,
      ...(input.settlementStatus !== undefined
        ? { settlementStatus: input.settlementStatus }
        : {}),
    },
  });
  return toRecord(row);
}

export async function markCourtesy(
  tenantId: string,
  id: string,
): Promise<SpcConsultationRecord> {
  const existing = await prisma.spcConsultation.findFirst({ where: { id, tenantId } });
  if (!existing) {
    throw new Error('SPC consultation not found');
  }

  const current = toPaymentStatus(existing.paymentStatus);
  const resolution = resolvePaymentStatusMark(current, 'cortesia');
  if (resolution.action === 'noop') {
    return toRecord(existing);
  }

  assertReceivableAmount({
    status: 'cortesia',
    salePriceCents: existing.salePriceCents,
    receivedCents: 0,
    spcCostCents: existing.spcCostCents,
  });

  const row = await prisma.spcConsultation.update({
    where: { id: existing.id },
    data: {
      paymentStatus: 'cortesia',
      receivedCents: 0,
      paymentMethod: null,
      cashEntryId: null,
      pixExternalId: null,
      pixIdempotencyKey: null,
      settlementStatus: 'na',
    },
  });
  return toRecord(row);
}

export async function getConsultationById(id: string): Promise<SpcConsultationRecord | null> {
  const row = await prisma.spcConsultation.findFirst({ where: { id } });
  return row ? toRecord(row) : null;
}

export async function findConsultationByPixExternalId(
  pixExternalId: string,
): Promise<SpcConsultationRecord | null> {
  const row = await prisma.spcConsultation.findFirst({
    where: { pixExternalId },
    orderBy: { createdAt: 'desc' },
  });
  return row ? toRecord(row) : null;
}

export type SetConsultationPixChargeInput = {
  tenantId: string;
  id: string;
  pixExternalId: string;
  pixIdempotencyKey: string;
};

export async function setConsultationPixCharge(
  input: SetConsultationPixChargeInput,
): Promise<SpcConsultationRecord> {
  const existing = await prisma.spcConsultation.findFirst({
    where: { id: input.id, tenantId: input.tenantId },
  });
  if (!existing) {
    throw new Error('SPC consultation not found');
  }

  const row = await prisma.spcConsultation.update({
    where: { id: existing.id },
    data: {
      pixExternalId: input.pixExternalId,
      pixIdempotencyKey: input.pixIdempotencyKey,
    },
  });
  return toRecord(row);
}

export async function markCancelled(
  tenantId: string,
  id: string,
): Promise<SpcConsultationRecord> {
  const existing = await prisma.spcConsultation.findFirst({ where: { id, tenantId } });
  if (!existing) {
    throw new Error('SPC consultation not found');
  }

  const current = toPaymentStatus(existing.paymentStatus);
  const resolution = resolvePaymentStatusMark(current, 'cancelada');
  if (resolution.action === 'noop') {
    return toRecord(existing);
  }

  const row = await prisma.spcConsultation.update({
    where: { id: existing.id },
    data: {
      paymentStatus: 'cancelada',
      receivedCents: 0,
      paymentMethod: null,
      cashEntryId: null,
      pixExternalId: null,
      pixIdempotencyKey: null,
      settlementStatus: 'na',
    },
  });
  return toRecord(row);
}