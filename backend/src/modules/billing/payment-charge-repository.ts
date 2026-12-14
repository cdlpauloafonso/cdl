import type {
  PaymentCharge as ChargeRow,
  PaymentChargeStatus,
  PaymentMethod,
  PaymentProvider,
} from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import type { PaymentChargeRecord } from './types.js';
import { isUniqueConstraintError, parseDateOnly, toDateOnlyString } from './prisma-utils.js';

function toRecord(row: ChargeRow): PaymentChargeRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    membershipInvoiceId: row.membershipInvoiceId,
    associateId: row.associateId,
    amountCents: row.amountCents,
    provider: row.provider,
    method: row.method,
    status: row.status,
    externalId: row.externalId,
    externalCustomerId: row.externalCustomerId,
    paymentUrl: row.paymentUrl,
    barcode: row.barcode,
    pixCopyPaste: row.pixCopyPaste,
    dueDate: toDateOnlyString(row.dueDate)!,
    idempotencyKey: row.idempotencyKey,
    confirmedAt: toDateOnlyString(row.confirmedAt),
    lastWebhookEventId: row.lastWebhookEventId,
  };
}

/** Sem `provider`, retorna a cobrança pendente mais recente independente do gateway (ex.: portal público do associado). */
export async function getPendingChargeForInvoice(
  tenantId: string,
  invoiceId: string,
  provider?: PaymentProvider,
): Promise<PaymentChargeRecord | null> {
  const row = await prisma.paymentCharge.findFirst({
    where: {
      tenantId,
      membershipInvoiceId: invoiceId,
      ...(provider ? { provider } : {}),
      status: { in: ['pending', 'overdue'] },
    },
    orderBy: { createdAt: 'desc' },
  });
  return row ? toRecord(row) : null;
}

export async function createPaymentCharge(input: {
  tenantId: string;
  membershipInvoiceId: string;
  associateId: string;
  amountCents: number;
  provider: PaymentProvider;
  method: PaymentMethod;
  dueDate: string;
  externalId: string;
  externalCustomerId?: string;
  paymentUrl?: string;
  barcode?: string;
  pixCopyPaste?: string;
  idempotencyKey: string;
}): Promise<PaymentChargeRecord> {
  const row = await prisma.paymentCharge.create({
    data: {
      tenantId: input.tenantId,
      membershipInvoiceId: input.membershipInvoiceId,
      associateId: input.associateId,
      amountCents: input.amountCents,
      provider: input.provider,
      method: input.method,
      status: 'pending',
      externalId: input.externalId,
      externalCustomerId: input.externalCustomerId,
      paymentUrl: input.paymentUrl,
      barcode: input.barcode,
      pixCopyPaste: input.pixCopyPaste,
      dueDate: parseDateOnly(input.dueDate),
      idempotencyKey: input.idempotencyKey,
    },
  });
  return toRecord(row);
}

export async function updatePaymentChargeStatus(
  tenantId: string,
  chargeId: string,
  status: PaymentChargeStatus,
  extra?: { confirmedAt?: string; externalEventId?: string },
): Promise<void> {
  await prisma.paymentCharge.update({
    where: { id: chargeId },
    data: {
      status,
      ...(extra?.confirmedAt ? { confirmedAt: parseDateOnly(extra.confirmedAt) } : {}),
      ...(extra?.externalEventId ? { lastWebhookEventId: extra.externalEventId } : {}),
    },
  });
}

export async function findChargeByExternalPaymentId(
  tenantId: string,
  externalId: string,
  provider: PaymentProvider,
): Promise<PaymentChargeRecord | null> {
  const row = await prisma.paymentCharge.findFirst({ where: { tenantId, externalId, provider } });
  return row ? toRecord(row) : null;
}

/**
 * Busca por externalId sem tenantId — usado por webhooks (ex.: Pix Sicoob) cujo payload
 * não traz o tenant. `(provider, externalId)` já é único no schema, então basta isso.
 */
export async function findChargeByExternalId(
  externalId: string,
  provider: PaymentProvider,
): Promise<PaymentChargeRecord | null> {
  const row = await prisma.paymentCharge.findUnique({ where: { provider_externalId: { provider, externalId } } });
  return row ? toRecord(row) : null;
}

/**
 * Reivindica um evento de webhook Asaas de forma atômica via constraint única
 * (id = evento Asaas) — substitui o par isBillingWebhookProcessed/markBillingWebhookProcessed
 * do Firestore, que tinha uma janela de corrida entre checar e marcar.
 * Retorna `false` se o evento já havia sido processado.
 */
export async function claimBillingWebhookEvent(
  eventId: string,
  meta: { tenantId: string; invoiceId?: string; paymentId?: string },
): Promise<boolean> {
  try {
    await prisma.billingWebhookEvent.create({
      data: {
        id: eventId,
        tenantId: meta.tenantId,
        invoiceId: meta.invoiceId,
        paymentId: meta.paymentId,
      },
    });
    return true;
  } catch (err) {
    if (isUniqueConstraintError(err)) return false;
    throw err;
  }
}
