import { getSicoobConfigEffective } from './config.js';
import { buildPixTxId, createPixCobranca, getPixCobranca } from './pix.js';
import { createBoleto, getBoletoByNossoNumero } from './boleto.js';
import { getAssociadoById } from '../../modules/associates/repository.js';
import { onlyDigits } from '../asaas/customer.js';
import { getInvoiceById } from '../../modules/billing/invoice-repository.js';
import {
  createPaymentCharge,
  getPendingChargeForInvoice,
} from '../../modules/billing/payment-charge-repository.js';
import type { FirestoreAssociadoDoc } from '../../modules/associates/types.js';

export type SicoobCheckoutMethod = 'pix' | 'boleto';

export type CreateSicoobChargeResult = {
  chargeId: string;
  externalId: string;
  method: SicoobCheckoutMethod;
  amountCents: number;
  pixCopyPaste?: string;
  boletoLinhaDigitavel?: string;
  boletoCodigoBarras?: string;
  boletoPdfUrl?: string;
};

function pickDevedorFromAssociado(a: FirestoreAssociadoDoc): { cpf?: string; cnpj?: string; nome: string } {
  const nome = a.razao_social?.trim() || a.empresa?.trim() || a.nome?.trim() || 'Associado';
  const documento = onlyDigits(a.cnpj);
  return documento.length > 11 ? { cnpj: documento, nome } : { cpf: documento, nome };
}

/** Cria ou reutiliza cobrança Sicoob (Pix ou boleto) para fatura de mensalidade. */
export async function createMembershipInvoiceChargeSicoob(
  tenantId: string,
  invoiceId: string,
  method: SicoobCheckoutMethod,
): Promise<CreateSicoobChargeResult> {
  const config = await getSicoobConfigEffective(tenantId);
  if (!config.enabled) throw new Error('SICOOB_NOT_CONFIGURED');

  const invoice = await getInvoiceById(tenantId, invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') throw new Error('Fatura já está quitada.');
  if (invoice.status === 'cancelled') throw new Error('Fatura cancelada.');

  const associate = await getAssociadoById(tenantId, invoice.associateId);
  if (!associate) throw new Error('Associado não encontrado.');

  const existing = await getPendingChargeForInvoice(tenantId, invoiceId, 'sicoob');
  if (existing?.externalId && existing.method === method) {
    if (method === 'pix') {
      const cobranca = await getPixCobranca(config, existing.externalId);
      return {
        chargeId: existing.id,
        externalId: existing.externalId,
        method,
        amountCents: existing.amountCents,
        pixCopyPaste: cobranca.pixCopiaECola,
      };
    }
    const boleto = await getBoletoByNossoNumero(config, Number(existing.externalId));
    return {
      chargeId: existing.id,
      externalId: existing.externalId,
      method,
      amountCents: existing.amountCents,
      boletoLinhaDigitavel: boleto.linhaDigitavel,
      boletoCodigoBarras: boleto.codigoBarras,
      boletoPdfUrl: boleto.pdfBoleto,
    };
  }

  const devedor = pickDevedorFromAssociado(associate);
  if (!devedor.cpf && !devedor.cnpj) throw new Error('CUSTOMER_DOCUMENT_REQUIRED');

  if (method === 'pix') {
    const txid = buildPixTxId(tenantId, invoiceId);
    const cobranca = await createPixCobranca(config, {
      txid,
      amountCents: invoice.amountCents,
      devedor,
      solicitacaoPagador: invoice.description ?? `Mensalidade ${invoice.billingPeriod}`,
    });

    const charge = await createPaymentCharge({
      tenantId,
      membershipInvoiceId: invoiceId,
      associateId: invoice.associateId,
      amountCents: invoice.amountCents,
      provider: 'sicoob',
      method: 'pix',
      dueDate: invoice.dueDate,
      externalId: txid,
      pixCopyPaste: cobranca.pixCopiaECola,
      idempotencyKey: `sicoob:pix:${txid}`,
    });

    return {
      chargeId: charge.id,
      externalId: txid,
      method,
      amountCents: invoice.amountCents,
      pixCopyPaste: cobranca.pixCopiaECola,
    };
  }

  // Bairro não existe no cadastro atual de associados (FirestoreAssociadoDoc) — enviado vazio.
  const boleto = await createBoleto(config, {
    seuNumero: invoiceId,
    amountCents: invoice.amountCents,
    dataVencimento: invoice.dueDate,
    pagador: {
      numeroCpfCnpj: devedor.cnpj ?? devedor.cpf ?? '',
      nome: devedor.nome,
      endereco: associate.endereco ?? '',
      bairro: '',
      cidade: associate.cidade ?? '',
      cep: onlyDigits(associate.cep ?? ''),
      uf: associate.estado ?? '',
      email: associate.email,
    },
    mensagensInstrucao: [invoice.description ?? `Mensalidade ${invoice.billingPeriod}`],
  });

  const charge = await createPaymentCharge({
    tenantId,
    membershipInvoiceId: invoiceId,
    associateId: invoice.associateId,
    amountCents: invoice.amountCents,
    provider: 'sicoob',
    method: 'boleto',
    dueDate: invoice.dueDate,
    externalId: String(boleto.nossoNumero),
    barcode: boleto.codigoBarras,
    paymentUrl: boleto.pdfBoleto,
    idempotencyKey: `sicoob:boleto:${invoiceId}`,
  });

  return {
    chargeId: charge.id,
    externalId: String(boleto.nossoNumero),
    method,
    amountCents: invoice.amountCents,
    boletoLinhaDigitavel: boleto.linhaDigitavel,
    boletoCodigoBarras: boleto.codigoBarras,
    boletoPdfUrl: boleto.pdfBoleto,
  };
}
