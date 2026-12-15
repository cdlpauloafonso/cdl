import type { AsaasWebhookEvent } from './types.js';
import { parseBillingExternalReference, parseSpcExternalReference } from './types.js';
import { handleBillingAsaasWebhookPayload } from './membership-billing-payment.js';
import { handleAsaasWebhookPayload } from './inscription-payment.js';
import { handleSpcAsaasWebhookPayload } from '../spc/pix-payment.js';

export type AsaasWebhookRoute = 'billing' | 'spc' | 'inscription';

export function resolveAsaasWebhookRoute(ref: string | undefined | null): AsaasWebhookRoute {
  if (parseBillingExternalReference(ref)) return 'billing';
  if (parseSpcExternalReference(ref)) return 'spc';
  return 'inscription';
}

/** Roteia webhook Asaas: mensalidade, consulta SPC ou inscrição. */
export async function dispatchAsaasWebhookPayload(payload: AsaasWebhookEvent): Promise<void> {
  const ref = payload.payment?.externalReference;
  const route = resolveAsaasWebhookRoute(ref);
  if (route === 'billing') {
    await handleBillingAsaasWebhookPayload(payload);
    return;
  }
  if (route === 'spc') {
    await handleSpcAsaasWebhookPayload(payload);
    return;
  }
  await handleAsaasWebhookPayload(payload);
}
