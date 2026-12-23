export type FinanceMovementType = 'income' | 'expense' | 'transfer';
export type FinanceStoredStatus =
  | 'draft'
  | 'pending'
  | 'partial'
  | 'paid'
  | 'received'
  | 'cancelled'
  | 'reversed'
  | 'completed';

export type FinanceDisplayStatus = FinanceStoredStatus | 'overdue';

export function todayInBrazil(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
}

export function computeTransactionTotal(input: {
  originalAmountCents: number;
  discountCents?: number;
  surchargeCents?: number;
  interestCents?: number;
  fineCents?: number;
}): number {
  const original = assertCents(input.originalAmountCents, 'Valor original');
  const discount = assertCents(input.discountCents ?? 0, 'Desconto');
  const surcharge = assertCents(input.surchargeCents ?? 0, 'Acréscimo');
  const interest = assertCents(input.interestCents ?? 0, 'Juros');
  const fine = assertCents(input.fineCents ?? 0, 'Multa');
  if (discount > original + surcharge + interest + fine) {
    throw new Error('Desconto não pode ser maior que o valor da transação.');
  }
  return original - discount + surcharge + interest + fine;
}

export function remainingAmount(totalAmountCents: number, paidAmountCents: number): number {
  const remaining = totalAmountCents - paidAmountCents;
  if (remaining < 0) throw new Error('Valor pago não pode ser maior que o valor total.');
  return remaining;
}

export function splitInstallments(totalAmountCents: number, count: number): number[] {
  if (!Number.isInteger(count) || count < 2 || count > 120) {
    throw new Error('Parcelamento exige de 2 a 120 parcelas.');
  }
  if (totalAmountCents < count) {
    throw new Error('Valor total insuficiente para a quantidade de parcelas.');
  }
  const base = Math.floor(totalAmountCents / count);
  const parts = Array.from({ length: count }, () => base);
  parts[count - 1] += totalAmountCents - base * count;
  return parts;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function daysBetweenIso(start: string, end: string): number {
  const [sy, sm, sd] = start.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = end.slice(0, 10).split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.round((endMs - startMs) / 86_400_000);
}

export function addFrequencyIso(
  isoDate: string,
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly',
  steps = 1,
): string {
  if (frequency === 'daily') return addDaysIso(isoDate, steps);
  if (frequency === 'weekly') return addDaysIso(isoDate, 7 * steps);
  if (frequency === 'biweekly') return addDaysIso(isoDate, 14 * steps);
  if (frequency === 'monthly') return addMonthsIso(isoDate, steps);
  if (frequency === 'quarterly') return addMonthsIso(isoDate, 3 * steps);
  return addMonthsIso(isoDate, 12 * steps);
}

export function recurrenceOccurrenceDates(input: {
  startDate: string;
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
  endDate?: string | null;
  maxOccurrences?: number;
}): string[] {
  const maxOccurrences = input.maxOccurrences ?? (input.endDate ? 36 : 12);
  const dates = [input.startDate.slice(0, 10)];
  for (let step = 1; step < maxOccurrences; step += 1) {
    const next = addFrequencyIso(input.startDate, input.frequency, step);
    if (input.endDate && next > input.endDate.slice(0, 10)) break;
    dates.push(next);
  }
  return dates;
}

export function addMonthsIso(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const safeDay = Math.min(day, lastDay);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function displayTransactionStatus(input: {
  status: FinanceStoredStatus;
  dueDate?: string | null;
  remainingAmountCents: number;
  today?: string;
}): FinanceDisplayStatus {
  if (input.status === 'cancelled' || input.status === 'reversed' || input.status === 'draft' || input.status === 'completed') {
    return input.status;
  }
  if (input.status === 'paid' || input.status === 'received') return input.status;
  const due = input.dueDate?.slice(0, 10);
  const today = input.today ?? todayInBrazil();
  if (due && due < today && input.remainingAmountCents > 0) return 'overdue';
  return input.status;
}

export function statusAfterPayment(input: {
  type: FinanceMovementType;
  totalAmountCents: number;
  paidAmountCents: number;
}): FinanceStoredStatus {
  if (input.type === 'transfer') return input.paidAmountCents >= input.totalAmountCents ? 'completed' : 'pending';
  if (input.paidAmountCents <= 0) return 'pending';
  if (input.paidAmountCents < input.totalAmountCents) return 'partial';
  return input.type === 'income' ? 'received' : 'paid';
}

function assertCents(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} deve ser um valor em centavos.`);
  return value;
}
