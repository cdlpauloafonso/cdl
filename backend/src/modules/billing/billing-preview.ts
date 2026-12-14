import { listMemberships } from './membership-repository.js';
import { currentBillingPeriod, listInvoices } from './invoice-repository.js';

export type PreviewBucket = 'not_invoiced' | 'open' | 'overdue' | 'paid' | 'other';

export type BillingPreviewRow = {
  membershipId: string;
  associateId: string;
  associateName?: string;
  amountCents: number;
  bucket: PreviewBucket;
  invoiceId?: string;
  invoiceStatus?: string;
};

export type BillingPreviewResult = {
  billingPeriod: string;
  counts: Record<PreviewBucket, number>;
  totalsCents: Record<PreviewBucket, number>;
  rows: BillingPreviewRow[];
};

const EMPTY_BUCKETS = (): Record<PreviewBucket, number> => ({
  not_invoiced: 0,
  open: 0,
  overdue: 0,
  paid: 0,
  other: 0,
});

function bucketForStatus(status: string): PreviewBucket {
  switch (status) {
    case 'open':
      return 'open';
    case 'overdue':
      return 'overdue';
    case 'paid':
      return 'paid';
    default:
      return 'other';
  }
}

export function classifyBillingPreview(input: {
  billingPeriod: string;
  memberships: Array<{ id: string; associateId: string; amountCents?: number | null }>;
  invoices: Array<{
    id: string;
    membershipId: string;
    associateId: string;
    associateName?: string;
    amountCents: number;
    status: string;
  }>;
  associateNames?: Record<string, string>;
}): BillingPreviewResult {
  const counts = EMPTY_BUCKETS();
  const totalsCents = EMPTY_BUCKETS();
  const invoiceByMembership = new Map(input.invoices.map((inv) => [inv.membershipId, inv]));
  const rows: BillingPreviewRow[] = [];

  for (const membership of input.memberships) {
    const invoice = invoiceByMembership.get(membership.id);
    const associateName =
      invoice?.associateName ??
      input.associateNames?.[membership.associateId] ??
      undefined;

    if (!invoice) {
      const amountCents = membership.amountCents ?? 0;
      const row: BillingPreviewRow = {
        membershipId: membership.id,
        associateId: membership.associateId,
        associateName,
        amountCents,
        bucket: 'not_invoiced',
      };
      rows.push(row);
      counts.not_invoiced += 1;
      totalsCents.not_invoiced += amountCents;
      continue;
    }

    const bucket = bucketForStatus(invoice.status);
    const row: BillingPreviewRow = {
      membershipId: membership.id,
      associateId: invoice.associateId,
      associateName,
      amountCents: invoice.amountCents,
      bucket,
      invoiceId: invoice.id,
      invoiceStatus: invoice.status,
    };
    rows.push(row);
    counts[bucket] += 1;
    totalsCents[bucket] += invoice.amountCents;
  }

  return {
    billingPeriod: input.billingPeriod,
    counts,
    totalsCents,
    rows,
  };
}

export async function buildBillingPreview(
  tenantId: string,
  billingPeriod: string,
): Promise<BillingPreviewResult> {
  if (!/^\d{4}-\d{2}$/.test(billingPeriod)) {
    throw new Error('Competência inválida (use YYYY-MM).');
  }

  const memberships = await listMemberships(tenantId, { status: 'active' });
  const invoices = await listInvoices(tenantId, { billingPeriod });

  return classifyBillingPreview({
    billingPeriod,
    memberships: memberships.map((m) => ({
      id: m.id,
      associateId: m.associateId,
      amountCents: m.amountCents,
    })),
    invoices: invoices.map((inv) => ({
      id: inv.id,
      membershipId: inv.membershipId,
      associateId: inv.associateId,
      associateName: inv.associateName ?? undefined,
      amountCents: inv.amountCents,
      status: inv.status,
    })),
  });
}

export { currentBillingPeriod };
