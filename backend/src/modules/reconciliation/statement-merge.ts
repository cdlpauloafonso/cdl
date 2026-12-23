import type { ParsedStatementLine } from './types.js';

type MergeableLine = {
  transactionDate: string;
  amountCents: number;
  description: string;
  bankReference?: string;
  externalReference?: string;
  direction?: 'credit' | 'debit';
};

function statementLineKey(line: MergeableLine): string {
  const date = line.transactionDate.slice(0, 10);
  const direction = line.direction === 'debit' ? 'debit' : 'credit';
  const reference = (line.bankReference || line.externalReference || '').trim();
  if (reference) return `ref|${date}|${line.amountCents}|${direction}|${reference}`;
  const description = line.description.trim().replace(/\s+/g, ' ').toUpperCase();
  return `txt|${date}|${line.amountCents}|${direction}|${description}`;
}

/** Compara a nova busca com as linhas já gravadas e devolve só o que ainda não existe. */
export function planStatementMerge(
  existing: MergeableLine[],
  incoming: ParsedStatementLine[],
): { additions: ParsedStatementLine[]; keptCount: number } {
  const remaining = new Map<string, number>();
  for (const line of existing) {
    const key = statementLineKey(line);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }

  const additions: ParsedStatementLine[] = [];
  let keptCount = 0;
  for (const line of incoming) {
    const key = statementLineKey(line);
    const left = remaining.get(key) ?? 0;
    if (left > 0) {
      remaining.set(key, left - 1);
      keptCount += 1;
      continue;
    }
    additions.push(line);
  }

  return { additions, keptCount };
}

export function normalizeIgnoreReason(reason: string): string {
  const trimmed = reason.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 3) {
    throw new Error('Informe o motivo para conferir a linha sem lançamento.');
  }
  return trimmed.slice(0, 240);
}
