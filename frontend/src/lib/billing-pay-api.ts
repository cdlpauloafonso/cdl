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
