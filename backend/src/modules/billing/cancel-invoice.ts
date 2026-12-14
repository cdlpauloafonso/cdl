import { prisma } from '../../lib/prisma.js';
import { baixarBoleto } from '../../lib/sicoob/boleto.js';
import { SicoobApiError } from '../../lib/sicoob/client.js';
import { getSicoobConfigEffective } from '../../lib/sicoob/config.js';
import { writeAuditLog } from './audit-log.js';
import { getInvoiceById } from './invoice-repository.js';
import type { MembershipInvoiceRecord } from './types.js';

function bankAlreadyWroteOff(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : '';
  return message.includes('baix');
}

function bankAlreadyPaid(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : '';
  return message.includes('liquid') || message.includes('pago') || message.includes('quitad');
}

/**
 * Cancela fatura em aberto ou vencida. Se houver boleto Sicoob, a baixa no banco
 * acontece antes da alteração local, para o título deixar de ser pagável.
 */
export async function cancelOpenInvoice(input: {
  tenantId: string;
  invoiceId: string;
  userId: string;
  userEmail?: string;
}): Promise<MembershipInvoiceRecord> {
  const invoice = await getInvoiceById(input.tenantId, input.invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') throw new Error('Fatura quitada não pode ser cancelada.');
  if (invoice.status === 'cancelled') throw new Error('Fatura já está cancelada.');
  if (invoice.status !== 'open' && invoice.status !== 'overdue') {
    throw new Error('Só é possível cancelar título em aberto ou vencido.');
  }

  const charges = await prisma.paymentCharge.findMany({
    where: {
      tenantId: input.tenantId,
      membershipInvoiceId: invoice.id,
      status: { in: ['pending', 'overdue'] },
    },
  });

  const boletos = charges.filter(
    (charge) => charge.provider === 'sicoob' && charge.method === 'boleto' && charge.externalId,
  );
  if (boletos.length > 0) {
    const config = await getSicoobConfigEffective(input.tenantId);
    for (const charge of boletos) {
      const nossoNumero = Number(charge.externalId);
      if (!Number.isFinite(nossoNumero) || nossoNumero <= 0) {
        throw new Error('Este título não tem nosso número válido para baixar no Sicoob.');
      }
      try {
        await baixarBoleto(config, nossoNumero);
      } catch (err) {
        if (bankAlreadyWroteOff(err)) continue;
        if (bankAlreadyPaid(err)) {
          throw new Error('Este título já foi pago no banco e não pode ser cancelado.');
        }
        if (err instanceof SicoobApiError || err instanceof Error) throw err;
        throw new Error('O Sicoob recusou a baixa deste boleto.');
      }
    }
  }

  if (charges.length > 0) {
    await prisma.paymentCharge.updateMany({
      where: { id: { in: charges.map((charge) => charge.id) } },
      data: { status: 'cancelled' },
    });
  }
  const row = await prisma.membershipInvoice.update({
    where: { id: invoice.id },
    data: { status: 'cancelled' },
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    action: 'billing.invoice.cancel',
    entityType: 'membershipInvoice',
    entityId: invoice.id,
    userId: input.userId,
    userEmail: input.userEmail,
    metadata: {
      source: 'manual',
      amountCents: invoice.amountCents,
      billingPeriod: invoice.billingPeriod,
      associateId: invoice.associateId,
      nossoNumeros: boletos.map((charge) => charge.externalId),
    },
  });

  return {
    ...invoice,
    status: row.status,
  };
}
