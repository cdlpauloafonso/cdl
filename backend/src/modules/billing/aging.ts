import { listInvoices } from './invoice-repository.js';

export type AgingRow = {
  associateId: string;
  associateName: string;
  invoiceCount: number;
  totalCents: number;
  oldestDueDate: string;
  maxDaysOverdue: number;
};

export type AgingResult = {
  asOf: string;
  rows: AgingRow[];
  totalCents: number;
  associateCount: number;
};

function daysOverdue(dueDate: string, asOf: string): number {
  const due = new Date(`${dueDate}T12:00:00`);
  const today = new Date(`${asOf}T12:00:00`);
  const diff = Math.round((today.getTime() - due.getTime()) / (24 * 60 * 60 * 1000));
  return Math.max(0, diff);
}

export function aggregateAging(input: {
  asOf: string;
  invoices: Array<{
    associateId: string;
    associateName?: string;
    amountCents: number;
    dueDate: string;
    status: string;
  }>;
}): AgingResult {
  const eligible = input.invoices.filter(
    (inv) => inv.status === 'open' || inv.status === 'overdue',
  );

  type Acc = {
    associateId: string;
    associateName: string;
    invoiceCount: number;
    totalCents: number;
    oldestDueDate: string;
    maxDaysOverdue: number;
  };

  const byAssociate = new Map<string, Acc>();

  for (const inv of eligible) {
    const days = daysOverdue(inv.dueDate, input.asOf);
    const existing = byAssociate.get(inv.associateId);
    if (!existing) {
      byAssociate.set(inv.associateId, {
        associateId: inv.associateId,
        associateName: inv.associateName?.trim() || inv.associateId,
        invoiceCount: 1,
        totalCents: inv.amountCents,
        oldestDueDate: inv.dueDate,
        maxDaysOverdue: days,
      });
      continue;
    }

    existing.invoiceCount += 1;
    existing.totalCents += inv.amountCents;
    if (inv.dueDate < existing.oldestDueDate) existing.oldestDueDate = inv.dueDate;
    if (days > existing.maxDaysOverdue) existing.maxDaysOverdue = days;
    if (!existing.associateName || existing.associateName === inv.associateId) {
      const name = inv.associateName?.trim();
      if (name) existing.associateName = name;
    }
  }

  const rows = Array.from(byAssociate.values()).sort((a, b) => b.totalCents - a.totalCents);
  const totalCents = rows.reduce((sum, row) => sum + row.totalCents, 0);

  return {
    asOf: input.asOf,
    rows,
    totalCents,
    associateCount: rows.length,
  };
}

export async function buildAging(tenantId: string, asOf?: string): Promise<AgingResult> {
  const day = asOf?.trim() || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Error('Data inválida (use YYYY-MM-DD).');
  }

  const [open, overdue] = await Promise.all([
    listInvoices(tenantId, { status: 'open' }),
    listInvoices(tenantId, { status: 'overdue' }),
  ]);

  return aggregateAging({
    asOf: day,
    invoices: [...open, ...overdue].map((inv) => ({
      associateId: inv.associateId,
      associateName: inv.associateName ?? undefined,
      amountCents: inv.amountCents,
      dueDate: inv.dueDate,
      status: inv.status,
    })),
  });
}
