import { AsaasApiError, asaasRequest } from './client.js';
import { findOrCreateAsaasCustomer, onlyDigits } from './customer.js';
import { getAsaasConfigEffective } from './config.js';
import type {
  AsaasPayment,
  AsaasPaymentIdentificationField,
  AsaasPaymentPixQrCode,
  AsaasWebhookEvent,
} from './types.js';
import {
  buildBillingExternalReference,
  parseBillingExternalReference,
} from './types.js';
import { getAssociadoById } from '../../modules/associates/repository.js';
import { getInvoiceById } from '../../modules/billing/invoice-repository.js';
import { markInvoicePaidFromWebhook } from '../../modules/billing/invoice-repository.js';
import {
  claimBillingWebhookEvent,
  createPaymentCharge,
  findChargeByExternalPaymentId,
  getPendingChargeForInvoice,
  updatePaymentChargeStatus,
} from '../../modules/billing/payment-charge-repository.js';
import type { FirestoreAssociadoDoc } from '../../modules/associates/types.js';

export type BillingCheckoutMethod = 'pix' | 'boleto';

const BILLING_TYPE: Record<BillingCheckoutMethod, string> = {
  pix: 'PIX',
  boleto: 'BOLETO',
};

const PAID_EVENTS = new Set([
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_RECEIVED_IN_CASH',
]);

const CANCELLED_EVENTS = new Set([
  'PAYMENT_DELETED',
  'PAYMENT_REFUNDED',
  'PAYMENT_OVERDUE',
]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickCustomerFromAssociado(a: FirestoreAssociadoDoc): {
  name: string;
  cpfCnpj: string;
  email?: string;
} {
  const name = a.razao_social?.trim() || a.empresa?.trim() || a.nome?.trim() || 'Associado';
  const cpfCnpj = onlyDigits(a.cnpj);
  const email = a.email?.trim() || undefined;
  return { name, cpfCnpj, email };
}

async function getAsaasPayment(
  paymentId: string,
  config: Awaited<ReturnType<typeof getAsaasConfigEffective>>,
): Promise<AsaasPayment> {
  return asaasRequest<AsaasPayment>(
    'GET',
    `/payments/${encodeURIComponent(paymentId)}`,
    undefined,
    config,
  );
}

async function fetchPixQr(
  paymentId: string,
  config: Awaited<ReturnType<typeof getAsaasConfigEffective>>,
): Promise<{ encodedImage: string; payload: string; expirationDate?: string } | null> {
  const delays = [0, 600, 1500, 3000];
  for (const delay of delays) {
    if (delay > 0) await sleep(delay);
    try {
      const qr = await asaasRequest<AsaasPaymentPixQrCode>(
        'GET',
        `/payments/${encodeURIComponent(paymentId)}/pixQrCode`,
        undefined,
        config,
      );
      if (qr.payload?.trim() && qr.encodedImage?.trim()) {
        return {
          encodedImage: qr.encodedImage.trim(),
          payload: qr.payload.trim(),
          expirationDate: qr.expirationDate,
        };
      }
    } catch (err) {
      if (err instanceof AsaasApiError) console.warn('[billing/asaas] pixQrCode:', paymentId, err.message);
    }
  }
  return null;
}

async function fetchBoleto(
  paymentId: string,
  config: Awaited<ReturnType<typeof getAsaasConfigEffective>>,
): Promise<{ identificationField: string; barCode?: string } | null> {
  const delays = [0, 600, 1500, 3000];
  for (const delay of delays) {
    if (delay > 0) await sleep(delay);
    try {
      const idField = await asaasRequest<AsaasPaymentIdentificationField>(
        'GET',
        `/payments/${encodeURIComponent(paymentId)}/identificationField`,
        undefined,
        config,
      );
      const identificationField = idField.identificationField?.trim();
      if (identificationField) {
        return {
          identificationField,
          barCode: idField.barCode?.trim(),
        };
      }
    } catch (err) {
      if (err instanceof AsaasApiError) console.warn('[billing/asaas] boleto:', paymentId, err.message);
    }
  }
  return null;
}

export type CreateBillingChargeResult = {
  chargeId: string;
  paymentId: string;
  invoiceUrl: string;
  amountCents: number;
  method: BillingCheckoutMethod;
  pix: { encodedImage: string; payload: string; expirationDate?: string } | null;
  boleto: { identificationField: string; barCode?: string } | null;
};

async function buildCheckoutFromExisting(
  chargeId: string,
  paymentId: string,
  invoiceUrl: string,
  amountCents: number,
  method: BillingCheckoutMethod,
  config: Awaited<ReturnType<typeof getAsaasConfigEffective>>,
): Promise<CreateBillingChargeResult> {
  const pix = method === 'pix' ? await fetchPixQr(paymentId, config) : null;
  const boleto = method === 'boleto' ? await fetchBoleto(paymentId, config) : null;
  return {
    chargeId,
    paymentId,
    invoiceUrl,
    amountCents,
    method,
    pix,
    boleto,
  };
}

/** Cria ou reutiliza cobrança Asaas para fatura de mensalidade. */
export async function createMembershipInvoiceCharge(
  tenantId: string,
  invoiceId: string,
  method: BillingCheckoutMethod,
): Promise<CreateBillingChargeResult> {
  const config = await getAsaasConfigEffective(tenantId);
  if (!config.enabled) throw new Error('ASAAS_NOT_CONFIGURED');

  const invoice = await getInvoiceById(tenantId, invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') throw new Error('Fatura já está quitada.');
  if (invoice.status === 'cancelled') throw new Error('Fatura cancelada.');

  const existing = await getPendingChargeForInvoice(tenantId, invoiceId, 'asaas');
  if (existing?.externalId && existing.paymentUrl) {
    return buildCheckoutFromExisting(
      existing.id,
      existing.externalId,
      existing.paymentUrl,
      existing.amountCents,
      existing.method === 'boleto' ? 'boleto' : 'pix',
      config,
    );
  }

  const associate = await getAssociadoById(tenantId, invoice.associateId);
  if (!associate) throw new Error('Associado não encontrado.');

  const customerInput = pickCustomerFromAssociado(associate);
  if (customerInput.cpfCnpj.length < 11) {
    throw new Error('CUSTOMER_DOCUMENT_REQUIRED');
  }

  const customer = await findOrCreateAsaasCustomer(customerInput, config);
  const amountReais = Math.round(invoice.amountCents) / 100;
  const billingType = BILLING_TYPE[method];
  const idempotencyKey = `${tenantId}:billing:${invoiceId}:${method}`;

  const payment = await asaasRequest<AsaasPayment>(
    'POST',
    '/payments',
    {
      customer: customer.id,
      billingType,
      value: amountReais,
      dueDate: invoice.dueDate,
      description: invoice.description || `Mensalidade ${invoice.billingPeriod}`,
      externalReference: buildBillingExternalReference(tenantId, invoiceId),
    },
    config,
  );

  const invoiceUrl = payment.invoiceUrl ?? payment.bankSlipUrl ?? '';
  if (!payment.id || !invoiceUrl) throw new Error('ASAAS_PAYMENT_INCOMPLETE');

  const pix = method === 'pix' ? await fetchPixQr(payment.id, config) : null;
  const boleto = method === 'boleto' ? await fetchBoleto(payment.id, config) : null;

  const charge = await createPaymentCharge({
    tenantId,
    membershipInvoiceId: invoiceId,
    associateId: invoice.associateId,
    amountCents: invoice.amountCents,
    provider: 'asaas',
    method,
    dueDate: invoice.dueDate,
    externalId: payment.id,
    externalCustomerId: customer.id,
    paymentUrl: invoiceUrl,
    barcode: boleto?.identificationField,
    pixCopyPaste: pix?.payload,
    idempotencyKey,
  });

  return {
    chargeId: charge.id,
    paymentId: payment.id,
    invoiceUrl,
    amountCents: invoice.amountCents,
    method,
    pix,
    boleto,
  };
}

export async function handleBillingAsaasWebhookPayload(payload: AsaasWebhookEvent): Promise<void> {
  const eventName = payload.event ?? '';
  const payment = payload.payment;
  const parsed = parseBillingExternalReference(payment?.externalReference);
  if (!parsed) return;

  const { tenantId, invoiceId } = parsed;
  const eventId = payload.id ?? `${eventName}:${payment?.id ?? ''}`;
  if (!eventId) return;

  // Dedupe atômico via constraint única (id do evento Asaas) — se já processado, encerra aqui.
  const claimed = await claimBillingWebhookEvent(eventId, {
    tenantId,
    invoiceId,
    paymentId: payment?.id,
  });
  if (!claimed) return;

  const charge =
    payment?.id ? await findChargeByExternalPaymentId(tenantId, payment.id, 'asaas') : null;

  if (PAID_EVENTS.has(eventName) || payment?.status === 'RECEIVED' || payment?.status === 'CONFIRMED') {
    const paidAt = new Date().toISOString().slice(0, 10);
    await markInvoicePaidFromWebhook({
      tenantId,
      invoiceId,
      paidAt,
      externalPaymentId: payment?.id,
      eventId,
    });
    if (charge) {
      await updatePaymentChargeStatus(tenantId, charge.id, 'confirmed', {
        confirmedAt: paidAt,
        externalEventId: eventId,
      });
    }
    return;
  }

  if (CANCELLED_EVENTS.has(eventName) && charge) {
    const status = payment?.status === 'OVERDUE' ? 'overdue' : 'cancelled';
    await updatePaymentChargeStatus(tenantId, charge.id, status, { externalEventId: eventId });
  }
}
