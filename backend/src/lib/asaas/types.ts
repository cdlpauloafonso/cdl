export type AsaasCustomer = {
  id: string;
  name?: string;
  cpfCnpj?: string;
  email?: string;
};

export type AsaasPayment = {
  id: string;
  customer: string;
  value: number;
  billingType?: string;
  status?: string;
  dueDate?: string;
  invoiceUrl?: string;
  bankSlipUrl?: string;
  externalReference?: string;
};

/** GET /v3/payments/{id}/pixQrCode */
export type AsaasPaymentPixQrCode = {
  encodedImage?: string;
  payload?: string;
  expirationDate?: string;
  description?: string;
};

/** GET /v3/payments/{id}/identificationField */
export type AsaasPaymentIdentificationField = {
  identificationField?: string;
  barCode?: string;
  nossoNumero?: string;
};

export type AsaasCreditCardInput = {
  holderName: string;
  number: string;
  expiryMonth: string;
  expiryYear: string;
  ccv: string;
};

export type AsaasCreditCardHolderInput = {
  name: string;
  email: string;
  cpfCnpj: string;
  postalCode: string;
  addressNumber: string;
  phone: string;
  addressComplement?: string;
  mobilePhone?: string;
};

export type AsaasWebhookEvent = {
  id?: string;
  event?: string;
  payment?: {
    id?: string;
    status?: string;
    externalReference?: string;
    value?: number;
  };
};

export const ASAAS_INSCRIPTION_REF_PREFIX = 'cdl:inscription:';
export const ASAAS_BILLING_REF_PREFIX = 'cdl:billing:';
export const ASAAS_SPC_REF_PREFIX = 'cdl:spc:';

export function buildInscriptionExternalReference(campaignId: string, inscriptionId: string): string {
  return `${ASAAS_INSCRIPTION_REF_PREFIX}${campaignId}:${inscriptionId}`;
}

export function buildBillingExternalReference(tenantId: string, invoiceId: string): string {
  return `${ASAAS_BILLING_REF_PREFIX}${tenantId}:${invoiceId}`;
}

export function parseInscriptionExternalReference(
  ref: string | undefined | null
): { campaignId: string; inscriptionId: string } | null {
  if (!ref || !ref.startsWith(ASAAS_INSCRIPTION_REF_PREFIX)) return null;
  const rest = ref.slice(ASAAS_INSCRIPTION_REF_PREFIX.length);
  const colon = rest.indexOf(':');
  if (colon <= 0 || colon >= rest.length - 1) return null;
  return {
    campaignId: rest.slice(0, colon),
    inscriptionId: rest.slice(colon + 1),
  };
}

export function parseBillingExternalReference(
  ref: string | undefined | null,
): { tenantId: string; invoiceId: string } | null {
  if (!ref || !ref.startsWith(ASAAS_BILLING_REF_PREFIX)) return null;
  const rest = ref.slice(ASAAS_BILLING_REF_PREFIX.length);
  const colon = rest.indexOf(':');
  if (colon <= 0 || colon >= rest.length - 1) return null;
  return {
    tenantId: rest.slice(0, colon),
    invoiceId: rest.slice(colon + 1),
  };
}

export function buildSpcExternalReference(consultationId: string): string {
  return `${ASAAS_SPC_REF_PREFIX}${consultationId}`;
}

/** `cdl:spc:{consultationId}` — consultationId é globalmente único (UUID). */
export function parseSpcExternalReference(ref: string | undefined | null): string | null {
  if (!ref || !ref.startsWith(ASAAS_SPC_REF_PREFIX)) return null;
  const consultationId = ref.slice(ASAAS_SPC_REF_PREFIX.length).trim();
  if (!consultationId) return null;
  return consultationId;
}
