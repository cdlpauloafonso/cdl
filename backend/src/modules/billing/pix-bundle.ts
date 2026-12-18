import crypto from 'node:crypto';
import type { PixBundleStatus, PixChargeBundle, PixChargeBundleItem } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { onlyDigits } from '../../lib/asaas/customer.js';
import { baixarBoleto } from '../../lib/sicoob/boleto.js';
import { getSicoobConfigEffective, type SicoobEffectiveConfig } from '../../lib/sicoob/config.js';
import { cancelPixCobranca, createPixCobranca, getPixCobranca } from '../../lib/sicoob/pix.js';
import type { PixWebhookEntry } from '../../lib/sicoob/types.js';
import { getAssociadoById } from '../associates/repository.js';
import { writeAuditLog } from './audit-log.js';
import { markInvoicePaidFromWebhook } from './invoice-repository.js';

const BUNDLE_TTL_SECONDS = 24 * 60 * 60;
const MAX_TITLES = 36;
/** Abaixo disso o QR pode expirar enquanto o associado ainda está pagando: gera outro. */
const REUSE_MIN_REMAINING_MS = 10 * 60 * 1000;
const WORKER_BATCH = 50;

type BundleWithItems = PixChargeBundle & { items: PixChargeBundleItem[] };

type BundlePayment = { endToEndId: string; valorCents: number; horario: string };

export type PixBundleView = {
  id: string;
  status: PixBundleStatus;
  amountCents: number;
  invoiceIds: string[];
  pixCopyPaste: string;
  expiresAt: string;
  paidAt: string | null;
};

export class PixBundleError extends Error {
  constructor(
    message: string,
    public readonly httpStatus = 400,
  ) {
    super(message);
    this.name = 'PixBundleError';
  }
}

function toView(bundle: BundleWithItems): PixBundleView {
  return {
    id: bundle.id,
    status: bundle.status,
    amountCents: bundle.amountCents,
    invoiceIds: bundle.items.map((item) => item.invoiceId),
    pixCopyPaste: bundle.pixCopyPaste,
    expiresAt: bundle.expiresAt.toISOString(),
    paidAt: bundle.paidAt ? bundle.paidAt.toISOString() : null,
  };
}

/** Bacen: txid alfanumérico de 26 a 35 caracteres. */
function newTxid(): string {
  return `cdlag${crypto.randomBytes(15).toString('hex')}`;
}

function sameInvoiceSet(bundle: BundleWithItems, invoiceIds: string[]): boolean {
  if (bundle.items.length !== invoiceIds.length) return false;
  const wanted = new Set(invoiceIds);
  return bundle.items.every((item) => wanted.has(item.invoiceId));
}

function todayInBrazil(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function loadBundle(where: { id: string } | { txid: string }): Promise<BundleWithItems | null> {
  return prisma.pixChargeBundle.findUnique({ where, include: { items: true } });
}

async function setStatusIfPending(bundleId: string, status: 'cancelled' | 'expired'): Promise<void> {
  await prisma.pixChargeBundle.updateMany({ where: { id: bundleId, status: 'pending' }, data: { status } });
}

/** Remove o QR no Sicoob. Se o banco recusar, o grupo continua pendente e o worker tenta de novo. */
async function cancelBundle(bundle: BundleWithItems, config: SicoobEffectiveConfig): Promise<void> {
  try {
    await cancelPixCobranca(config, bundle.txid);
  } catch (err) {
    console.warn('[pix-agrupado] cancelar', bundle.txid, errorMessage(err));
    return;
  }
  await setStatusIfPending(bundle.id, 'cancelled');
}

/** Baixa no banco os boletos individuais do título, para não serem pagos de novo. */
async function writeOffInvoiceCharges(
  tenantId: string,
  invoiceId: string,
  config: SicoobEffectiveConfig,
): Promise<string[]> {
  const charges = await prisma.paymentCharge.findMany({
    where: { tenantId, membershipInvoiceId: invoiceId, status: { in: ['pending', 'overdue'] } },
  });
  const failures: string[] = [];
  for (const charge of charges) {
    if (charge.provider !== 'sicoob' || charge.method !== 'boleto' || !charge.externalId) continue;
    const nossoNumero = Number(charge.externalId);
    if (!Number.isFinite(nossoNumero) || nossoNumero <= 0) continue;
    try {
      await baixarBoleto(config, nossoNumero);
    } catch (err) {
      const message = errorMessage(err);
      if (!message.toLowerCase().includes('baix')) failures.push(`${charge.externalId}: ${message}`);
    }
  }
  if (charges.length > 0) {
    await prisma.paymentCharge.updateMany({
      where: { id: { in: charges.map((charge) => charge.id) } },
      data: { status: 'cancelled' },
    });
  }
  return failures;
}

/**
 * Quita os títulos do grupo. Aceita grupo já cancelado/expirado localmente: se o dinheiro
 * entrou, os títulos precisam ser baixados mesmo assim.
 */
async function settleBundle(bundle: BundleWithItems, payment: BundlePayment): Promise<void> {
  if (payment.valorCents < bundle.amountCents) {
    console.error('[pix-agrupado] valor menor que o total', bundle.txid, payment.valorCents, bundle.amountCents);
    await writeAuditLog({
      tenantId: bundle.tenantId,
      action: 'billing.pix_bundle.underpaid',
      entityType: 'pixChargeBundle',
      entityId: bundle.id,
      userId: 'sicoob-pix-agrupado',
      metadata: { txid: bundle.txid, endToEndId: payment.endToEndId, receivedCents: payment.valorCents, expectedCents: bundle.amountCents },
    });
    return;
  }

  const paidAt = payment.horario.slice(0, 10) || todayInBrazil();
  const claimed = await prisma.pixChargeBundle.updateMany({
    where: { id: bundle.id, status: { not: 'paid' } },
    data: { status: 'paid', paidAt: new Date(payment.horario || Date.now()), endToEndId: payment.endToEndId },
  });
  if (claimed.count === 0) return;

  const config = await getSicoobConfigEffective(bundle.tenantId);
  const duplicated: string[] = [];
  const writeOffFailures: string[] = [];
  for (const item of bundle.items) {
    const invoice = await prisma.membershipInvoice.findUnique({ where: { id: item.invoiceId } });
    if (!invoice) continue;
    if (invoice.status === 'paid' || invoice.status === 'cancelled') {
      duplicated.push(invoice.id);
      continue;
    }
    await markInvoicePaidFromWebhook({
      tenantId: bundle.tenantId,
      invoiceId: invoice.id,
      paidAt,
      externalPaymentId: payment.endToEndId,
      eventId: `sicoob:${payment.endToEndId}`,
      source: 'sicoob-pix-agrupado',
    });
    if (config.enabled) {
      writeOffFailures.push(...(await writeOffInvoiceCharges(bundle.tenantId, invoice.id, config)));
    }
  }

  await writeAuditLog({
    tenantId: bundle.tenantId,
    action: 'billing.pix_bundle.paid',
    entityType: 'pixChargeBundle',
    entityId: bundle.id,
    userId: 'sicoob-pix-agrupado',
    metadata: {
      txid: bundle.txid,
      endToEndId: payment.endToEndId,
      amountCents: bundle.amountCents,
      receivedCents: payment.valorCents,
      invoiceIds: bundle.items.map((item) => item.invoiceId),
      // Títulos que já estavam quitados ou cancelados: o valor deles precisa ser devolvido ou conciliado.
      duplicatedInvoiceIds: duplicated,
      boletoWriteOffFailures: writeOffFailures,
    },
  });
  if (duplicated.length > 0 || writeOffFailures.length > 0) {
    console.error('[pix-agrupado] conferir manualmente', bundle.txid, { duplicated, writeOffFailures });
  }
}

function paymentFromEntry(entry: PixWebhookEntry, fallbackCents: number): BundlePayment {
  const valor = Number.parseFloat(entry.valor);
  return {
    endToEndId: entry.endToEndId,
    valorCents: Number.isFinite(valor) ? Math.round(valor * 100) : fallbackCents,
    horario: entry.horario ?? new Date().toISOString(),
  };
}

/** Consulta o Sicoob e atualiza o grupo: quita, cancela ou expira conforme o estado real. */
async function refreshBundle(bundle: BundleWithItems, config: SicoobEffectiveConfig): Promise<BundleWithItems> {
  if (bundle.status === 'paid') return bundle;

  let cobranca;
  try {
    cobranca = await getPixCobranca(config, bundle.txid);
  } catch (err) {
    console.warn('[pix-agrupado] consultar', bundle.txid, errorMessage(err));
    return bundle;
  }

  if (cobranca.status === 'CONCLUIDA') {
    const entry = cobranca.pix?.[0];
    await settleBundle(
      bundle,
      entry
        ? paymentFromEntry(entry, bundle.amountCents)
        : { endToEndId: `txid:${bundle.txid}`, valorCents: bundle.amountCents, horario: new Date().toISOString() },
    );
    return (await loadBundle({ id: bundle.id })) ?? bundle;
  }
  if (bundle.status !== 'pending') return bundle;

  if (cobranca.status === 'REMOVIDA_PELO_USUARIO_RECEBEDOR' || cobranca.status === 'REMOVIDA_PELO_PSP') {
    await setStatusIfPending(bundle.id, 'cancelled');
  } else if (bundle.expiresAt.getTime() <= Date.now()) {
    await setStatusIfPending(bundle.id, 'expired');
  } else {
    const stillOpen = await prisma.membershipInvoice.count({
      where: { id: { in: bundle.items.map((item) => item.invoiceId) }, status: { in: ['open', 'overdue'] } },
    });
    if (stillOpen !== bundle.items.length) await cancelBundle(bundle, config);
  }
  return (await loadBundle({ id: bundle.id })) ?? bundle;
}

async function sicoobPixConfig(tenantId: string): Promise<SicoobEffectiveConfig> {
  const config = await getSicoobConfigEffective(tenantId);
  if (!config.enabled || !config.pixKey) {
    throw new PixBundleError('Pagamento por Pix indisponível no momento. Use o boleto de cada título.', 503);
  }
  return config;
}

/** Gera (ou reaproveita) um Pix único com a soma dos títulos escolhidos. Nada é quitado aqui. */
export async function createAssociatePixBundle(
  tenantId: string,
  associateId: string,
  rawInvoiceIds: string[],
): Promise<PixBundleView> {
  const invoiceIds = [...new Set(rawInvoiceIds.map((id) => id.trim()).filter(Boolean))];
  if (invoiceIds.length === 0) throw new PixBundleError('Selecione ao menos um título.');
  if (invoiceIds.length > MAX_TITLES) throw new PixBundleError(`Selecione no máximo ${MAX_TITLES} títulos.`);

  const config = await sicoobPixConfig(tenantId);

  const pending = await prisma.pixChargeBundle.findMany({
    where: { tenantId, associateId, status: 'pending' },
    include: { items: true },
    orderBy: { createdAt: 'desc' },
  });
  for (const previous of pending) {
    const current = await refreshBundle(previous, config);
    if (
      current.status === 'pending' &&
      sameInvoiceSet(current, invoiceIds) &&
      current.expiresAt.getTime() - Date.now() > REUSE_MIN_REMAINING_MS
    ) {
      return toView(current);
    }
    if (current.status === 'pending') await cancelBundle(current, config);
  }

  const invoices = await prisma.membershipInvoice.findMany({
    where: { id: { in: invoiceIds }, tenantId, associateId, status: { in: ['open', 'overdue'] } },
    orderBy: { dueDate: 'asc' },
  });
  if (invoices.length !== invoiceIds.length) {
    throw new PixBundleError('Algum título selecionado não está mais em aberto. Atualize a página.', 409);
  }
  const amountCents = invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0);
  if (amountCents <= 0) throw new PixBundleError('Valor total inválido.');

  const associate = await getAssociadoById(tenantId, associateId);
  const nome = (associate?.razao_social?.trim() || associate?.empresa?.trim() || associate?.nome?.trim() || 'Associado').slice(0, 140);
  const documento = onlyDigits(associate?.cnpj ?? '');
  if (documento.length !== 11 && documento.length !== 14) {
    throw new PixBundleError('Cadastro sem CPF/CNPJ válido. Fale com a CDL para atualizar.', 422);
  }

  const txid = newTxid();
  const cobranca = await createPixCobranca(config, {
    txid,
    amountCents,
    devedor: documento.length === 14 ? { cnpj: documento, nome } : { cpf: documento, nome },
    solicitacaoPagador: `CDL Paulo Afonso - ${invoices.length} mensalidade(s) em aberto`,
    expiracaoSegundos: BUNDLE_TTL_SECONDS,
  });
  if (!cobranca.pixCopiaECola) {
    await cancelPixCobranca(config, txid).catch(() => undefined);
    throw new PixBundleError('O banco não devolveu o código Pix. Tente novamente em instantes.', 502);
  }

  const bundle = await prisma.pixChargeBundle.create({
    data: {
      tenantId,
      associateId,
      provider: 'sicoob',
      txid,
      amountCents,
      pixCopyPaste: cobranca.pixCopiaECola,
      expiresAt: new Date(Date.now() + BUNDLE_TTL_SECONDS * 1000),
      items: { create: invoices.map((invoice) => ({ invoiceId: invoice.id, amountCents: invoice.amountCents })) },
    },
    include: { items: true },
  });

  await writeAuditLog({
    tenantId,
    action: 'billing.pix_bundle.create',
    entityType: 'pixChargeBundle',
    entityId: bundle.id,
    userId: 'associado-cobrancas',
    metadata: { txid, amountCents, associateId, invoiceIds: invoices.map((invoice) => invoice.id) },
  });

  return toView(bundle);
}

/** Estado atual do Pix agrupado, consultando o Sicoob se ainda estiver pendente. */
export async function getAssociatePixBundle(
  tenantId: string,
  associateId: string,
  bundleId: string,
): Promise<PixBundleView> {
  const bundle = await prisma.pixChargeBundle.findFirst({
    where: { id: bundleId, tenantId, associateId },
    include: { items: true },
  });
  if (!bundle) throw new PixBundleError('Pix não encontrado.', 404);
  if (bundle.status !== 'pending') return toView(bundle);

  const config = await getSicoobConfigEffective(tenantId);
  if (!config.enabled) return toView(bundle);
  return toView(await refreshBundle(bundle, config));
}

/** Pix agrupado pendente e ainda válido, para a página reabrir o mesmo QR. */
export async function findActiveAssociatePixBundle(
  tenantId: string,
  associateId: string,
): Promise<PixBundleView | null> {
  const bundle = await prisma.pixChargeBundle.findFirst({
    where: { tenantId, associateId, status: 'pending', expiresAt: { gt: new Date() } },
    include: { items: true },
    orderBy: { createdAt: 'desc' },
  });
  return bundle ? toView(bundle) : null;
}

/** Webhook Pix Sicoob. Retorna `true` se o txid era de um Pix agrupado. */
export async function settlePixBundleFromSicoobPix(entry: PixWebhookEntry): Promise<boolean> {
  const bundle = await loadBundle({ txid: entry.txid });
  if (!bundle) return false;
  await settleBundle(bundle, paymentFromEntry(entry, bundle.amountCents));
  return true;
}

/** Confere os Pix agrupados pendentes no Sicoob. Cobre o caso de o webhook não chegar. */
export async function checkPendingPixBundles(): Promise<void> {
  const pending = await prisma.pixChargeBundle.findMany({
    where: { status: 'pending' },
    include: { items: true },
    orderBy: { createdAt: 'asc' },
    take: WORKER_BATCH,
  });
  const configByTenant = new Map<string, SicoobEffectiveConfig | null>();
  for (const bundle of pending) {
    let config = configByTenant.get(bundle.tenantId);
    if (config === undefined) {
      const loaded = await getSicoobConfigEffective(bundle.tenantId).catch(() => null);
      config = loaded?.enabled ? loaded : null;
      configByTenant.set(bundle.tenantId, config);
    }
    if (!config) continue;
    try {
      await refreshBundle(bundle, config);
    } catch (err) {
      console.error('[pix-agrupado] worker', bundle.txid, errorMessage(err));
    }
  }
}

export function startPixBundleWorker(intervalMs = 2 * 60 * 1000): void {
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    checkPendingPixBundles()
      .catch((err) => console.error('[pix-agrupado] worker', errorMessage(err)))
      .finally(() => {
        running = false;
      });
  };
  setInterval(tick, intervalMs);
  setTimeout(tick, 30_000);
}
