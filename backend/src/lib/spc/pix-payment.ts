import { AsaasApiError, asaasRequest } from '../asaas/client.js';
import { getAsaasConfigEffective } from '../asaas/config.js';
import { findOrCreateAsaasCustomer, onlyDigits } from '../asaas/customer.js';
import type { AsaasPayment, AsaasPaymentPixQrCode, AsaasWebhookEvent } from '../asaas/types.js';
import {
  buildSpcExternalReference,
  parseSpcExternalReference,
} from '../asaas/types.js';
import { sicoobRequest } from '../sicoob/client.js';
import { getSicoobConfigEffective } from '../sicoob/config.js';
import { createPixCobranca, getPixCobranca } from '../sicoob/pix.js';
import type { PixWebhookEntry } from '../sicoob/types.js';
import {
  findConsultationByPixExternalId,
  getConsultation,
  getConsultationById,
  markPaid,
  setConsultationPixCharge,
  type SpcConsultationRecord,
} from './consultations-repository.js';
import { SpcInvalidStatusTransitionError } from './consultation-status.js';

export { buildSpcExternalReference, parseSpcExternalReference };

export type SpcPixProvider = 'asaas' | 'sicoob';

export type SpcPixChargeResult = {
  provider: SpcPixProvider;
  externalId: string;
  amountCents: number;
  copyPaste: string;
  encodedImage?: string;
  expirationDate?: string;
  idempotencyKey: string;
};

export class SpcPixPaymentError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus: number) {
    super(message);
    this.name = 'SpcPixPaymentError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const PAID_EVENTS = new Set([
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_RECEIVED_IN_CASH',
]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function todayIsoDateBr(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function buildPixIdempotencyKey(tenantId: string, consultationId: string, provider: SpcPixProvider): string {
  return `${provider}:${tenantId}:spc:${consultationId}:pix`;
}

function parseProviderFromIdempotencyKey(key: string | null): SpcPixProvider | null {
  if (!key) return null;
  if (key.startsWith('asaas:')) return 'asaas';
  if (key.startsWith('sicoob:')) return 'sicoob';
  return null;
}

/** Bacen: txid 26–35 chars, determinístico por tenant + consulta. */
export function buildSpcPixTxId(tenantId: string, consultationId: string): string {
  const raw = `sc${tenantId}${consultationId}`.replace(/[^a-zA-Z0-9]/g, '');
  return raw.length >= 26 ? raw.slice(0, 35) : raw.padEnd(26, '0');
}

export async function resolveSpcPixProvider(tenantId: string): Promise<SpcPixProvider> {
  const asaas = await getAsaasConfigEffective(tenantId);
  if (asaas.enabled) return 'asaas';
  const sicoob = await getSicoobConfigEffective(tenantId);
  if (sicoob.enabled) return 'sicoob';
  throw new SpcPixPaymentError(
    'PIX_PROVIDER_NOT_CONFIGURED',
    'Nenhum provedor PIX (Asaas ou Sicoob) está habilitado para esta instituição.',
    503,
  );
}

async function fetchAsaasPixQr(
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
      if (err instanceof AsaasApiError) {
        console.warn('[spc/pix] asaas pixQrCode:', paymentId, err.message);
      }
    }
  }
  return null;
}

function pickDevedor(record: SpcConsultationRecord): { cpf?: string; cnpj?: string; nome: string } {
  const nome =
    record.consumerName?.trim() || `Consulta SPC ${record.protocolFormatted}`;
  const documento = onlyDigits(record.document);
  if (documento.length > 11) {
    return { cnpj: documento, nome };
  }
  return { cpf: documento, nome };
}

async function createAsaasSpcPixCharge(
  tenantId: string,
  record: SpcConsultationRecord,
): Promise<SpcPixChargeResult> {
  const config = await getAsaasConfigEffective(tenantId);
  if (!config.enabled) {
    throw new SpcPixPaymentError('ASAAS_NOT_CONFIGURED', 'Asaas não configurado.', 503);
  }

  const devedor = pickDevedor(record);
  const cpfCnpj = devedor.cnpj ?? devedor.cpf ?? '';
  if (cpfCnpj.length < 11) {
    throw new SpcPixPaymentError('CUSTOMER_DOCUMENT_REQUIRED', 'Documento do consultado inválido.', 400);
  }

  const customer = await findOrCreateAsaasCustomer(
    { name: devedor.nome, cpfCnpj },
    config,
  );

  const idempotencyKey = buildPixIdempotencyKey(tenantId, record.id, 'asaas');
  const amountReais = Math.round(record.salePriceCents) / 100;

  const payment = await asaasRequest<AsaasPayment>(
    'POST',
    '/payments',
    {
      customer: customer.id,
      billingType: 'PIX',
      value: amountReais,
      dueDate: todayIsoDateBr(),
      description: `Consulta SPC protocolo ${record.protocolFormatted}`,
      externalReference: buildSpcExternalReference(record.id),
    },
    config,
  );

  if (!payment.id) {
    throw new SpcPixPaymentError('ASAAS_PAYMENT_INCOMPLETE', 'Cobrança PIX Asaas incompleta.', 502);
  }

  const pix = await fetchAsaasPixQr(payment.id, config);
  if (!pix) {
    throw new SpcPixPaymentError('ASAAS_PIX_QR_UNAVAILABLE', 'QR Code PIX indisponível no momento.', 502);
  }

  return {
    provider: 'asaas',
    externalId: payment.id,
    amountCents: record.salePriceCents,
    copyPaste: pix.payload,
    encodedImage: pix.encodedImage,
    expirationDate: pix.expirationDate,
    idempotencyKey,
  };
}

async function createSicoobSpcPixCharge(
  tenantId: string,
  record: SpcConsultationRecord,
): Promise<SpcPixChargeResult> {
  const config = await getSicoobConfigEffective(tenantId);
  if (!config.enabled) {
    throw new SpcPixPaymentError('SICOOB_NOT_CONFIGURED', 'Sicoob não configurado.', 503);
  }

  const devedor = pickDevedor(record);
  if (!devedor.cpf && !devedor.cnpj) {
    throw new SpcPixPaymentError('CUSTOMER_DOCUMENT_REQUIRED', 'Documento do consultado inválido.', 400);
  }

  const txid = buildSpcPixTxId(tenantId, record.id);
  const idempotencyKey = buildPixIdempotencyKey(tenantId, record.id, 'sicoob');

  const cobranca = await createPixCobranca(config, {
    txid,
    amountCents: record.salePriceCents,
    devedor,
    solicitacaoPagador: `Consulta SPC protocolo ${record.protocolFormatted}`,
  });

  const copyPaste = cobranca.pixCopiaECola?.trim();
  if (!copyPaste) {
    throw new SpcPixPaymentError('SICOOB_PIX_UNAVAILABLE', 'Código PIX copia-e-cola indisponível.', 502);
  }

  return {
    provider: 'sicoob',
    externalId: txid,
    amountCents: record.salePriceCents,
    copyPaste,
    idempotencyKey,
  };
}

async function loadExistingPixCharge(
  tenantId: string,
  record: SpcConsultationRecord,
): Promise<SpcPixChargeResult | null> {
  if (!record.pixExternalId || !record.pixIdempotencyKey) return null;

  const provider = parseProviderFromIdempotencyKey(record.pixIdempotencyKey);
  if (provider === 'asaas') {
    const config = await getAsaasConfigEffective(tenantId);
    const pix = await fetchAsaasPixQr(record.pixExternalId, config);
    if (!pix) return null;
    return {
      provider: 'asaas',
      externalId: record.pixExternalId,
      amountCents: record.salePriceCents,
      copyPaste: pix.payload,
      encodedImage: pix.encodedImage,
      expirationDate: pix.expirationDate,
      idempotencyKey: record.pixIdempotencyKey,
    };
  }

  if (provider === 'sicoob') {
    const config = await getSicoobConfigEffective(tenantId);
    const cobranca = await getPixCobranca(config, record.pixExternalId);
    const copyPaste = cobranca.pixCopiaECola?.trim();
    if (!copyPaste) return null;
    return {
      provider: 'sicoob',
      externalId: record.pixExternalId,
      amountCents: record.salePriceCents,
      copyPaste,
      idempotencyKey: record.pixIdempotencyKey,
    };
  }

  return null;
}

export async function createSpcPixCharge(
  tenantId: string,
  consultationId: string,
): Promise<SpcPixChargeResult> {
  const record = await getConsultation(tenantId, consultationId);
  if (!record) {
    throw new SpcPixPaymentError('NOT_FOUND', 'Consulta não encontrada.', 404);
  }
  if (record.paymentStatus !== 'pendente') {
    throw new SpcPixPaymentError(
      'INVALID_STATUS',
      'Só é possível gerar PIX para consultas com pagamento pendente.',
      409,
    );
  }

  const existing = await loadExistingPixCharge(tenantId, record);
  if (existing) {
    return existing;
  }

  const provider = await resolveSpcPixProvider(tenantId);
  const charge =
    provider === 'asaas'
      ? await createAsaasSpcPixCharge(tenantId, record)
      : await createSicoobSpcPixCharge(tenantId, record);

  await setConsultationPixCharge({
    tenantId,
    id: consultationId,
    pixExternalId: charge.externalId,
    pixIdempotencyKey: charge.idempotencyKey,
  });

  return charge;
}

export async function settleSpcConsultationFromPixWebhook(input: {
  consultationId: string;
  receivedCents?: number;
}): Promise<void> {
  const record = await getConsultationById(input.consultationId);
  if (!record || record.paymentStatus !== 'pendente') {
    return;
  }

  const receivedCents = input.receivedCents ?? record.salePriceCents;

  try {
    await markPaid({
      tenantId: record.tenantId,
      id: record.id,
      receivedCents,
      paymentMethod: 'pix',
      pixExternalId: record.pixExternalId,
      settlementStatus: 'na',
    });
  } catch (err) {
    if (err instanceof SpcInvalidStatusTransitionError) {
      return;
    }
    throw err;
  }
}

export async function handleSpcAsaasWebhookPayload(payload: AsaasWebhookEvent): Promise<void> {
  const consultationId = parseSpcExternalReference(payload.payment?.externalReference);
  if (!consultationId) return;

  const eventName = payload.event ?? '';
  const payment = payload.payment;

  if (
    PAID_EVENTS.has(eventName) ||
    payment?.status === 'RECEIVED' ||
    payment?.status === 'CONFIRMED'
  ) {
    const valueReais = payment?.value;
    const receivedCents =
      typeof valueReais === 'number' && Number.isFinite(valueReais)
        ? Math.round(valueReais * 100)
        : undefined;
    await settleSpcConsultationFromPixWebhook({ consultationId, receivedCents });
  }
}

export async function settleSpcConsultationFromSicoobPix(entry: PixWebhookEntry): Promise<void> {
  if (!entry.txid) return;
  const record = await findConsultationByPixExternalId(entry.txid);
  if (!record || record.paymentStatus !== 'pendente') return;

  const valor = Number.parseFloat(entry.valor);
  const receivedCents = Number.isFinite(valor) ? Math.round(valor * 100) : undefined;

  await settleSpcConsultationFromPixWebhook({
    consultationId: record.id,
    receivedCents,
  });
}

export async function cancelSpcPixCharge(tenantId: string, pixExternalId: string): Promise<void> {
  if (!pixExternalId.trim()) {
    return;
  }

  const record = await findConsultationByPixExternalId(pixExternalId);
  const provider = parseProviderFromIdempotencyKey(record?.pixIdempotencyKey ?? null) ?? 'asaas';

  if (provider === 'sicoob') {
    const config = await getSicoobConfigEffective(tenantId);
    if (!config.enabled) return;
    try {
      await sicoobRequest(
        'PATCH',
        `/cob/${encodeURIComponent(pixExternalId)}`,
        config,
        { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'cancel sicoob pix';
      console.warn('[spc/pix] sicoob cancel:', pixExternalId, message);
    }
    return;
  }

  const config = await getAsaasConfigEffective(tenantId);
  if (!config.enabled) return;

  try {
    await asaasRequest('DELETE', `/payments/${encodeURIComponent(pixExternalId)}`, undefined, config);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'cancel asaas payment';
    console.warn('[spc/pix] asaas cancel:', pixExternalId, message);
  }
}