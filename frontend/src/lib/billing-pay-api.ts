import { getApiBaseUrl } from '@/lib/api-base';
import { formatCentsBRL } from '@/lib/money-utils';

export type PublicPaymentPageData = {
  expired: boolean;
  tradeName?: string;
  billingPeriod?: string;
  dueDate?: string;
  amountCents?: number;
  status?: string;
  paymentUrl?: string | null;
  pixCopyPaste?: string | null;
  barcode?: string | null;
  error?: string;
};

export type PublicCobrancaTitulo = {
  invoiceId: string;
  faturaLabel: string;
  dueDate: string;
  amountCents: number;
  nossoNumero: string;
  linhaDigitavel: string;
  pixPayload: string;
  atrasado: boolean;
};

export type PublicCobrancaPacote = {
  associateName: string;
  document: string;
  url: string;
  titles: PublicCobrancaTitulo[];
  error?: string;
};

export async function fetchPublicCobrancas(token: string): Promise<PublicCobrancaPacote> {
  const base = getApiBaseUrl();
  const res = await fetch(`${base}/api/public/billing/cobrancas/${encodeURIComponent(token)}`, {
    cache: 'no-store',
  });
  const body = (await res.json().catch(() => ({}))) as PublicCobrancaPacote;
  if (!res.ok) throw new Error(body.error ?? 'Não foi possível carregar as cobranças.');
  return body;
}

export async function fetchPublicCobrancaPdf(token: string, invoiceId: string): Promise<{ pdf: string; nossoNumero: string }> {
  const base = getApiBaseUrl();
  const res = await fetch(
    `${base}/api/public/billing/cobrancas/${encodeURIComponent(token)}/pdf/${encodeURIComponent(invoiceId)}`,
    { cache: 'no-store' },
  );
  const body = (await res.json().catch(() => ({}))) as { pdf?: string; nossoNumero?: string; error?: string };
  if (!res.ok || !body.pdf) throw new Error(body.error ?? 'Não foi possível abrir o boleto.');
  return { pdf: body.pdf, nossoNumero: body.nossoNumero ?? 'boleto' };
}

export async function fetchPublicPaymentPage(token: string): Promise<PublicPaymentPageData> {
  const base = getApiBaseUrl();
  const res = await fetch(`${base}/api/public/billing/pay/${encodeURIComponent(token)}`, {
    cache: 'no-store',
  });
  const body = (await res.json().catch(() => ({}))) as PublicPaymentPageData;
  if (res.status === 410) return { expired: true, error: body.error };
  if (!res.ok) return { expired: true, error: body.error ?? 'Não foi possível carregar.' };
  return { ...body, expired: false };
}

export { formatCentsBRL };
