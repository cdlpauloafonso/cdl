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

export type PublicPixAgrupado = {
  id: string;
  status: 'pending' | 'paid' | 'cancelled' | 'expired';
  amountCents: number;
  invoiceIds: string[];
  pixCopyPaste: string;
  expiresAt: string;
  paidAt: string | null;
};

export type PublicCobrancaPacote = {
  associateName: string;
  document: string;
  url: string;
  titles: PublicCobrancaTitulo[];
  pixAgrupado?: PublicPixAgrupado | null;
  error?: string;
};

export async function createPublicPixAgrupado(token: string, invoiceIds: string[]): Promise<PublicPixAgrupado> {
  const base = getApiBaseUrl();
  const res = await fetch(`${base}/api/public/billing/cobrancas/${encodeURIComponent(token)}/pix-agrupado`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ invoiceIds }),
    cache: 'no-store',
  }).catch(() => {
    throw new Error('Sem conexão com o servidor. Verifique a internet e tente novamente.');
  });
  const body = (await res.json().catch(() => ({}))) as PublicPixAgrupado & { error?: string };
  if (!res.ok) throw new Error(body.error ?? 'Não foi possível gerar o Pix.');
  return body;
}

export async function fetchPublicPixAgrupado(token: string, bundleId: string): Promise<PublicPixAgrupado> {
  const base = getApiBaseUrl();
  const res = await fetch(
    `${base}/api/public/billing/cobrancas/${encodeURIComponent(token)}/pix-agrupado/${encodeURIComponent(bundleId)}`,
    { cache: 'no-store' },
  );
  const body = (await res.json().catch(() => ({}))) as PublicPixAgrupado & { error?: string };
  if (!res.ok) throw new Error(body.error ?? 'Não foi possível consultar o Pix.');
  return body;
}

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
