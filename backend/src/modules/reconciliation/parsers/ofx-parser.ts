import type { ParsedStatementLine } from '../types.js';

/** Converte DTPOSTED OFX (20260310120000 ou 20260310) para YYYY-MM-DD. */
function parseOfxDate(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, '').slice(0, 8);
  if (digits.length < 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function parseOfxAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // OFX usa decimal americano (150.00), não BR (150,00)
  const val = parseFloat(trimmed.replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(val)) return null;
  return Math.round(Math.abs(val) * 100);
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}>([^<\\n]+)`, 'i');
  const m = block.match(re);
  return m?.[1]?.trim() ?? '';
}

/**
 * Parser OFX simplificado (SGML/XML) — extrato bancário.
 * Importa apenas créditos (entradas).
 */
export function parseOfxContent(text: string): ParsedStatementLine[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const blocks = normalized.split(/<STMTTRN>/i).slice(1);
  const lines: ParsedStatementLine[] = [];

  for (const block of blocks) {
    const segment = block.split(/<\/STMTTRN>/i)[0] ?? block;
    const trnType = extractTag(segment, 'TRNTYPE').toUpperCase();
    const amountRaw = extractTag(segment, 'TRNAMT');
    const amountCents = parseOfxAmount(amountRaw);
    if (amountCents == null || amountCents <= 0) continue;

    const isCredit =
      trnType === 'CREDIT' ||
      trnType === 'DEP' ||
      trnType === 'XFER' ||
      (!trnType && !amountRaw.startsWith('-'));
    if (!isCredit && amountRaw.startsWith('-')) continue;

    const dateRaw = extractTag(segment, 'DTPOSTED') || extractTag(segment, 'DTUSER');
    const transactionDate = parseOfxDate(dateRaw);
    if (!transactionDate) continue;

    const description =
      extractTag(segment, 'MEMO') ||
      extractTag(segment, 'NAME') ||
      extractTag(segment, 'CHECKNUM') ||
      'Crédito';

    const fitId = extractTag(segment, 'FITID');
    const checkNum = extractTag(segment, 'CHECKNUM');

    lines.push({
      transactionDate,
      amountCents,
      description,
      bankReference: fitId || checkNum || undefined,
      externalReference: fitId || undefined,
    });
  }

  return lines;
}
