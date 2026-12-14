import type { AsaasWebhookEvent } from './types.js';
import { parseBillingExternalReference } from './types.js';
import { handleBillingAsaasWebhookPayload } from './membership-billing-payment.js';
import { handleAsaasWebhookPayload } from './inscription-payment.js';

/** Roteia webhook Asaas: mensalidade (`cdl:billing:`) ou inscrição (`cdl:inscription:`). */
export async function dispatchAsaasWebhookPayload(payload: AsaasWebhookEvent): Promise<void> {
  const ref = payload.payment?.externalReference;
  if (parseBillingExternalReference(ref)) {
    await handleBillingAsaasWebhookPayload(payload);
    return;
  }
  await handleAsaasWebhookPayload(payload);
}
