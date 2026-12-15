import { z } from 'zod';
import type { CashEntryDoc } from '../../modules/finance/cash-book-repository.js';
import { createCashEntry } from '../../modules/finance/cash-book-repository.js';
import { toConsultationSummary, type SpcConsultationSummary } from './consultation-api.js';
import {
  getConsultation,
  markCancelled,
  markCourtesy,
  markPaid,
  setConsultationCashEntryId,
  type SpcConsultationRecord,
} from './consultations-repository.js';
import { SpcInvalidStatusTransitionError } from './consultation-status.js';
import { SPC_AMOUNT_BELOW_COST, SpcAmountBelowCostError } from './payment-rules.js';
import { cancelSpcPixCharge } from './pix-payment.js';
import type { SpcPaymentMethod } from './types.js';

export const payConsultationBodySchema = z.object({
  method: z.enum(['dinheiro', 'cartao_maquina', 'pix']),
  receivedCents: z.number().int().min(0),
});

export type PayConsultationBody = z.infer<typeof payConsultationBodySchema>;

export class ConsultationPaymentError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus: number) {
    super(message);
    this.name = 'ConsultationPaymentError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const SPC_CASH_CATEGORY = 'Consultas SPC';

function formatTodayBrDate(): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date());
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  return `${day}/${month}/${year}`;
}

function cashEntryDescription(record: SpcConsultationRecord): string {
  return `Consulta SPC protocolo ${record.protocolFormatted}`;
}

export type ConsultationPaymentDeps = {
  getConsultation: typeof getConsultation;
  markPaid: typeof markPaid;
  markCourtesy: typeof markCourtesy;
  markCancelled: typeof markCancelled;
  createCashEntry: typeof createCashEntry;
  cancelPix: typeof cancelSpcPixCharge;
  setCashEntryId: typeof setConsultationCashEntryId;
};

const defaultDeps: ConsultationPaymentDeps = {
  getConsultation,
  markPaid,
  markCourtesy,
  markCancelled,
  createCashEntry,
  cancelPix: cancelSpcPixCharge,
  setCashEntryId: setConsultationCashEntryId,
};

async function cancelOpenPixIfAny(
  deps: ConsultationPaymentDeps,
  tenantId: string,
  record: SpcConsultationRecord,
): Promise<void> {
  if (!record.pixExternalId) return;
  await deps.cancelPix(tenantId, record.pixExternalId);
}

function mapPaymentError(err: unknown): never {
  if (err instanceof ConsultationPaymentError) throw err;
  if (err instanceof SpcAmountBelowCostError) {
    throw new ConsultationPaymentError(SPC_AMOUNT_BELOW_COST, err.message, 400);
  }
  if (err instanceof SpcInvalidStatusTransitionError) {
    throw new ConsultationPaymentError(err.code, err.message, 409);
  }
  if (err instanceof Error && err.message === 'SPC consultation not found') {
    throw new ConsultationPaymentError('NOT_FOUND', 'Consulta não encontrada.', 404);
  }
  const message = err instanceof Error ? err.message : 'Erro ao processar pagamento';
  throw new ConsultationPaymentError('PAYMENT_FAILED', message, 500);
}

async function createDinheiroCashEntry(
  deps: ConsultationPaymentDeps,
  tenantId: string,
  record: SpcConsultationRecord,
  receivedCents: number,
): Promise<string> {
  const entry: CashEntryDoc = await deps.createCashEntry(tenantId, {
    data: formatTodayBrDate(),
    descricao: cashEntryDescription(record),
    categoria: SPC_CASH_CATEGORY,
    tipo: 'entrada',
    valor: receivedCents / 100,
    metodo_pagamento: 'dinheiro',
    status: 'confirmado',
  });
  return entry.id;
}

function settlementForMethod(method: SpcPaymentMethod): 'na' | 'pending_manual' {
  if (method === 'cartao_maquina') return 'pending_manual';
  return 'na';
}

export async function payConsultation(
  input: {
    tenantId: string;
    consultationId: string;
    body: PayConsultationBody;
  },
  deps: ConsultationPaymentDeps = defaultDeps,
): Promise<SpcConsultationSummary> {
  const record = await deps.getConsultation(input.tenantId, input.consultationId);
  if (!record) {
    throw new ConsultationPaymentError('NOT_FOUND', 'Consulta não encontrada.', 404);
  }

  if (record.paymentStatus === 'pago') {
    return toConsultationSummary(record);
  }
  if (record.paymentStatus !== 'pendente') {
    throw new ConsultationPaymentError(
      'SPC_INVALID_STATUS_TRANSITION',
      `Invalid SPC consultation payment status transition: ${record.paymentStatus} → pago`,
      409,
    );
  }

  const method = input.body.method;

  try {
    if (method === 'dinheiro' || method === 'cartao_maquina') {
      await cancelOpenPixIfAny(deps, input.tenantId, record);
    }

    let updated = await deps.markPaid({
      tenantId: input.tenantId,
      id: input.consultationId,
      receivedCents: input.body.receivedCents,
      paymentMethod: method,
      cashEntryId: method === 'dinheiro' ? record.cashEntryId : null,
      settlementStatus: settlementForMethod(method),
    });

    if (method === 'dinheiro' && !updated.cashEntryId) {
      const cashEntryId = await createDinheiroCashEntry(
        deps,
        input.tenantId,
        updated,
        input.body.receivedCents,
      );
      updated = await deps.setCashEntryId(input.tenantId, input.consultationId, cashEntryId);
    }

    return toConsultationSummary(updated);
  } catch (err) {
    mapPaymentError(err);
  }
}

export async function courtesyConsultation(
  input: { tenantId: string; consultationId: string },
  deps: ConsultationPaymentDeps = defaultDeps,
): Promise<SpcConsultationSummary> {
  const record = await deps.getConsultation(input.tenantId, input.consultationId);
  if (!record) {
    throw new ConsultationPaymentError('NOT_FOUND', 'Consulta não encontrada.', 404);
  }

  try {
    await cancelOpenPixIfAny(deps, input.tenantId, record);
    const updated = await deps.markCourtesy(input.tenantId, input.consultationId);
    return toConsultationSummary(updated);
  } catch (err) {
    mapPaymentError(err);
  }
}

export async function cancelConsultationPayment(
  input: { tenantId: string; consultationId: string },
  deps: ConsultationPaymentDeps = defaultDeps,
): Promise<SpcConsultationSummary> {
  const record = await deps.getConsultation(input.tenantId, input.consultationId);
  if (!record) {
    throw new ConsultationPaymentError('NOT_FOUND', 'Consulta não encontrada.', 404);
  }

  try {
    await cancelOpenPixIfAny(deps, input.tenantId, record);
    const updated = await deps.markCancelled(input.tenantId, input.consultationId);
    return toConsultationSummary(updated);
  } catch (err) {
    mapPaymentError(err);
  }
}