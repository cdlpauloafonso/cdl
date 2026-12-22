import type { ParsedStatementLine } from '../types.js';

function detectDelimiter(headerLine: string): string {
  const semicolons = (headerLine.match(/;/g) ?? []).length;
  const commas = (headerLine.match(/,/g) ?? []).length;
  return semicolons >= commas ? ';' : ',';
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && ch === delimiter) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

const DATE_KEYS = ['data', 'date', 'dt', 'data_movimento', 'data_lancamento', 'dt_movimento'];
const AMOUNT_KEYS = [
  'valor',
  'amount',
  'credito',
  'valor_credito',
  'entrada',
  'vl_credito',
  'credit',
];
const DEBIT_KEYS = ['debito', 'valor_debito', 'saida', 'debit'];
const DESC_KEYS = [
  'descricao',
  'historico',
  'memo',
  'lancamento',
  'detalhe',
  'descricao_lancamento',
  'description',
];
const REF_KEYS = ['documento', 'numero_documento', 'id', 'referencia', 'fitid', 'e2e', 'end_to_end'];

function parseBrazilianDate(raw: string): string | null {
  const trimmed = raw.trim();
  const br = trimmed.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

function parseBrazilianAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const negative = trimmed.startsWith('-') || trimmed.includes('D');
  const cleaned = trimmed
    .replace(/[^\d,.-]/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const val = parseFloat(cleaned);
  if (!Number.isFinite(val)) return null;
  const cents = Math.round(Math.abs(val) * 100);
  return negative ? -cents : cents;
}

function pickColumn(headers: string[], keys: string[]): number {
  for (const key of keys) {
    const idx = headers.indexOf(key);
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * Parser CSV de extrato — suporta separador ; ou , e cabeçalhos comuns de bancos BR.
 * Importa créditos e débitos, cada um com a direção do lançamento.
 */
export function parseCsvContent(text: string): ParsedStatementLine[] {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n').filter(Boolean);
  if (lines.length < 2) return [];

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map(normalizeHeader);

  const dateIdx = pickColumn(headers, DATE_KEYS);
  const creditIdx = pickColumn(headers, AMOUNT_KEYS);
  const debitIdx = pickColumn(headers, DEBIT_KEYS);
  const descIdx = pickColumn(headers, DESC_KEYS);
  const refIdx = pickColumn(headers, REF_KEYS);

  if (dateIdx < 0) {
    throw new Error('CSV: coluna de data não encontrada (data, date, data_movimento…).');
  }
  if (creditIdx < 0 && debitIdx < 0) {
    throw new Error('CSV: coluna de valor não encontrada (valor, credito, amount…).');
  }

  const result: ParsedStatementLine[] = [];

  for (let r = 1; r < lines.length; r++) {
    const cells = parseCsvLine(lines[r], delimiter);
    const transactionDate = parseBrazilianDate(cells[dateIdx] ?? '');
    if (!transactionDate) continue;

    let amountCents = 0;
    let direction: ParsedStatementLine['direction'] = 'credit';
    if (creditIdx >= 0) {
      const credit = parseBrazilianAmount(cells[creditIdx] ?? '') ?? 0;
      if (credit > 0) {
        amountCents = credit;
        direction = 'credit';
      } else if (credit < 0) {
        amountCents = Math.abs(credit);
        direction = 'debit';
      }
    }
    if (amountCents <= 0 && debitIdx >= 0) {
      const debit = parseBrazilianAmount(cells[debitIdx] ?? '');
      if (debit != null && debit !== 0) {
        amountCents = Math.abs(debit);
        direction = 'debit';
      }
    }
    if (amountCents <= 0) continue;

    const description = descIdx >= 0 ? (cells[descIdx] ?? '').trim() || 'Lançamento' : 'Lançamento';
    const bankReference = refIdx >= 0 ? (cells[refIdx] ?? '').trim() || undefined : undefined;

    result.push({
      transactionDate,
      amountCents,
      description,
      bankReference,
      externalReference: bankReference,
      direction,
    });
  }

  return result;
}
