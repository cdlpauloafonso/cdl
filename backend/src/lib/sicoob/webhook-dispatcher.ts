import { markInvoicePaidFromWebhook } from '../../modules/billing/invoice-repository.js';
import {
  claimBillingWebhookEvent,
  findChargeByExternalId,
  updatePaymentChargeStatus,
} from '../../modules/billing/payment-charge-repository.js';
import { settlePixBundleFromSicoobPix } from '../../modules/billing/pix-bundle.js';
import { settleSpcConsultationFromSicoobPix } from '../spc/pix-payment.js';
import type { PixWebhookPayload } from './types.js';

/**
 * Webhook Pix (padrão Bacen): Sicoob envia `{"pix":[{txid, endToEndId, valor, horario, ...}]}`.
 * `endToEndId` é o identificador único da transação atribuído pelo Bacen — usado como
 * chave de dedupe (não há "id de evento" documentado pelo Sicoob como no Asaas).
 */
export async function handleSicoobPixWebhookPayload(payload: PixWebhookPayload): Promise<void> {
  const entries = Array.isArray(payload?.pix) ? payload.pix : [];

  for (const entry of entries) {
    if (!entry.txid || !entry.endToEndId) continue;

    const charge = await findChargeByExternalId(entry.txid, 'sicoob');
    if (!charge) {
      if (await settlePixBundleFromSicoobPix(entry)) continue;
      await settleSpcConsultationFromSicoobPix(entry);
      continue;
    }

    const eventId = `sicoob:${entry.endToEndId}`;
    const claimed = await claimBillingWebhookEvent(eventId, {
      tenantId: charge.tenantId,
      invoiceId: charge.membershipInvoiceId,
      paymentId: entry.txid,
    });
    if (!claimed) continue; // já processado

    const paidAt = (entry.horario ?? new Date().toISOString()).slice(0, 10);

    await markInvoicePaidFromWebhook({
      tenantId: charge.tenantId,
      invoiceId: charge.membershipInvoiceId,
      paidAt,
      externalPaymentId: entry.endToEndId,
      eventId,
    });

    await updatePaymentChargeStatus(charge.tenantId, charge.id, 'confirmed', {
      confirmedAt: paidAt,
      externalEventId: eventId,
    });
  }
}
