export type BoletoNotifyScope = 'overdue' | 'upcoming' | 'both' | 'open';

export type NoticeInvoice = {
  id: string;
  associateId: string;
  billingPeriod: string;
  dueDate: string;
  status: string;
};

export type NoticeSelection = {
  scope: BoletoNotifyScope;
  upcomingDays: number;
  dueFrom?: string;
  dueTo?: string;
  billingPeriod?: string;
  invoiceIds?: string[];
  associateIds?: string[];
};

const OPEN_STATUSES = new Set(['open', 'overdue']);

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function matchesScope(dueDate: string, scope: BoletoNotifyScope, today: string, until: string): boolean {
  switch (scope) {
    case 'overdue':
      return dueDate < today;
    case 'upcoming':
      return dueDate >= today && dueDate <= until;
    case 'both':
      return dueDate <= until;
    case 'open':
      return true;
    default: {
      const exhaustive: never = scope;
      return exhaustive;
    }
  }
}

function inDuePeriod(dueDate: string, dueFrom?: string, dueTo?: string): boolean {
  if (dueFrom && dueDate < dueFrom) return false;
  if (dueTo && dueDate > dueTo) return false;
  return true;
}

function matchesBillingPeriod(invoice: NoticeInvoice, billingPeriod?: string): boolean {
  if (!billingPeriod) return true;
  return invoice.billingPeriod === billingPeriod || invoice.dueDate.startsWith(billingPeriod);
}

export function selectNoticeInvoices<T extends NoticeInvoice>(
  invoices: T[],
  selection: NoticeSelection,
  today: string,
): T[] {
  const until = addDays(today, selection.upcomingDays);
  const invoiceIds = selection.invoiceIds;
  const associateIds = selection.associateIds;
  const invoiceSet = invoiceIds ? new Set(invoiceIds) : null;
  const associateSet = associateIds ? new Set(associateIds) : null;
  const explicitInvoices = Boolean(invoiceSet);

  return invoices.filter((invoice) => {
    if (!OPEN_STATUSES.has(invoice.status)) return false;
    if (invoiceSet && !invoiceSet.has(invoice.id)) return false;
    if (associateSet && !associateSet.has(invoice.associateId)) return false;
    if (!inDuePeriod(invoice.dueDate, selection.dueFrom, selection.dueTo)) return false;
    if (!matchesBillingPeriod(invoice, selection.billingPeriod)) return false;
    if (!explicitInvoices && !matchesScope(invoice.dueDate, selection.scope, today, until)) return false;
    return true;
  });
}

export function isIsoDate(value: string | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}
