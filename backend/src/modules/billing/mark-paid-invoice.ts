import { prisma } from '../../lib/prisma.js';
import { asaasRequest } from '../../lib/asaas/client.js';
import { getAsaasConfigEffective } from '../../lib/asaas/config.js';
import type { AsaasPayment } from '../../lib/asaas/types.js';
import { baixarBoleto } from '../../lib/sicoob/boleto.js';
import { getSicoobConfigEffective } from '../../lib/sicoob/config.js';
import { cancelPixCobranca } from '../../lib/sicoob/pix.js';
import { markInvoicePaidManual } from './invoice-repository.js';
import { getInvoiceById } from './invoice-repository.js';
import type { MembershipInvoiceRecord } from './types.js';

function bankAlreadyWroteOff(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : '';
  return message.includes('baix') || message.includes('removid');
}

function bankAlreadyPaid(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : '';
  return message.includes('liquid') || message.includes('pago') || message.includes('quitad') || message.includes('conclu');
}

const ASAAS_PAID = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);

/**
 * Quita o título manualmente e, antes disso, encerra no banco qualquer cobrança
 * ainda pagável (boleto Sicoob, Pix Sicoob ou cobrança Asaas). Se o banco recusar
 * a baixa, o título não é marcado como pago.
 */
export async function markInvoicePaidAndWriteOffCharges(input: {
  tenantId: string;
  invoiceId: string;
  paidAt: string;
  userId: string;
  userEmail?: string;
  reason?: string;
}): Promise<MembershipInvoiceRecord> {
  const invoice = await getInvoiceById(input.tenantId, input.invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') throw new Error('Fatura já está quitada.');
  if (invoice.status === 'cancelled') throw new Error('Fatura cancelada não pode ser quitada.');

  const charges = await prisma.paymentCharge.findMany({
    where: {
      tenantId: input.tenantId,
      membershipInvoiceId: invoice.id,
      status: { in: ['pending', 'overdue'] },
    },
  });

  const sicoobBoletos = charges.filter(
    (charge) => charge.provider === 'sicoob' && charge.method === 'boleto' && charge.externalId,
  );
  if (sicoobBoletos.length > 0) {
    const config = await getSicoobConfigEffective(input.tenantId);
    for (const charge of sicoobBoletos) {
      const nossoNumero = Number(charge.externalId);
      if (!Number.isFinite(nossoNumero) || nossoNumero <= 0) {
        throw new Error('Este título não tem nosso número válido para baixar no Sicoob.');
      }
      try {
        await baixarBoleto(config, nossoNumero);
      } catch (err) {
        if (bankAlreadyWroteOff(err) || bankAlreadyPaid(err)) continue;
        throw err instanceof Error ? err : new Error('O Sicoob recusou a baixa deste boleto.');
      }
    }
  }

  const sicoobPix = charges.filter(
    (charge) => charge.provider === 'sicoob' && charge.method === 'pix' && charge.externalId,
  );
  if (sicoobPix.length > 0) {
    const config = await getSicoobConfigEffective(input.tenantId);
    for (const charge of sicoobPix) {
      try {
        await cancelPixCobranca(config, charge.externalId!);
      } catch (err) {
        if (bankAlreadyWroteOff(err) || bankAlreadyPaid(err)) continue;
        throw err instanceof Error ? err : new Error('O Sicoob recusou o cancelamento deste Pix.');
      }
    }
  }

  const asaasCharges = charges.filter((charge) => charge.provider === 'asaas' && charge.externalId);
  if (asaasCharges.length > 0) {
    const config = await getAsaasConfigEffective(input.tenantId);
    for (const charge of asaasCharges) {
      const paymentId = charge.externalId!;
      let payment: AsaasPayment | null = null;
      try {
        payment = await asaasRequest<AsaasPayment>(
          'GET',
          `/payments/${encodeURIComponent(paymentId)}`,
          undefined,
          config,
        );
      } catch (err) {
        const status = err && typeof err === 'object' && 'status' in err ? Number((err as { status?: number }).status) : 0;
        if (status === 404) continue;
        throw err instanceof Error ? err : new Error('Não foi possível consultar a cobrança no Asaas.');
      }
      const status = String(payment?.status ?? '').toUpperCase();
      if (ASAAS_PAID.has(status) || status === 'DELETED' || status === 'REFUNDED') continue;
      try {
        await asaasRequest<unknown>('DELETE', `/payments/${encodeURIComponent(paymentId)}`, undefined, config);
      } catch (err) {
        const httpStatus = err && typeof err === 'object' && 'status' in err ? Number((err as { status?: number }).status) : 0;
        if (httpStatus === 404) continue;
        throw err instanceof Error ? err : new Error('O Asaas recusou o cancelamento desta cobrança.');
      }
    }
  }

  if (charges.length > 0) {
    await prisma.paymentCharge.updateMany({
      where: { id: { in: charges.map((charge) => charge.id) } },
      data: { status: 'cancelled' },
    });
  }

  return markInvoicePaidManual(input);
}
