export function invoiceIdsPaidByMatch(input: {
  settledInvoiceIds?: string[];
  linkedInvoiceIds: string[];
  auditPaidInvoiceIds: string[];
}): string[] {
  if (input.settledInvoiceIds) {
    const allowed = new Set(input.linkedInvoiceIds);
    return [...new Set(input.settledInvoiceIds.filter((id) => allowed.has(id)))];
  }
  const paidHere = new Set(input.auditPaidInvoiceIds);
  return input.linkedInvoiceIds.filter((id) => paidHere.has(id));
}

export function reopenInvoiceStatus(dueDate: string, today: string): 'open' | 'overdue' {
  return dueDate.slice(0, 10) < today.slice(0, 10) ? 'overdue' : 'open';
}
