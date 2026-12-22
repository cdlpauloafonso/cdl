import type { ParsedStatementLine } from '../types.js';

export type ParsedOfxStatement = {
  bankCode?: string;
  accountId?: string;
  lines: ParsedStatementLine[];
};

/** Converte DTPOSTED OFX (20260310120000 ou 20260310) para YYYY-MM-DD. */
function parseOfxDate(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, '').slice(0, 8);
  if (digits.length < 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function parseOfxSignedCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // OFX usa decimal americano (150.00), não BR (150,00)
  const val = parseFloat(trimmed.replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(val) || val === 0) return null;
  return Math.round(val * 100);
}

function ofxDirection(trnType: string, signedCents: number): 'credit' | 'debit' {
  if (trnType === 'DEBIT' || trnType === 'DEBITO') return 'debit';
  if (trnType === 'CREDIT' || trnType === 'DEP' || trnType === 'CREDITO') return 'credit';
  return signedCents < 0 ? 'debit' : 'credit';
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}>([^<\\n]+)`, 'i');
  const m = block.match(re);
  return m?.[1]?.trim() ?? '';
}

function usefulRef(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '0') return undefined;
  return trimmed;
}

function buildDescription(memo: string, name: string): string {
  const parts = [memo, name].map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return 'Crédito';
  if (parts.length === 2 && parts[0]!.toLowerCase() === parts[1]!.toLowerCase()) return parts[0]!;
  return parts.join(' · ');
}

/**
 * OFX da Sicoob declara CHARSET:1252. O cabeçalho é ASCII, então dá para
 * decidir a página de código antes de interpretar o corpo.
 */
export function decodeOfxBuffer(buffer: Buffer): string {
  const header = buffer.subarray(0, 512).toString('latin1');
  const charset = header.match(/CHARSET:\s*(\d+)/i)?.[1] ?? '';
  const encoding = header.match(/ENCODING:\s*([^\s]+)/i)?.[1]?.toUpperCase() ?? '';

  if (charset === '1252' || charset === '8859' || encoding === 'USASCII') {
    return new TextDecoder('windows-1252').decode(buffer);
  }
  return buffer.toString('utf8');
}

/**
 * Parser OFX simplificado (SGML/XML) — extrato bancário.
 * Importa créditos e débitos, cada um com a direção do lançamento.
 */
export function parseOfxStatement(text: string): ParsedOfxStatement {
  const normalized = text.replace(/\r\n/g, '\n');
  const bankCode = usefulRef(extractTag(normalized, 'BANKID'));
  const accountId = usefulRef(extractTag(normalized, 'ACCTID'));
  const blocks = normalized.split(/<STMTTRN>/i).slice(1);
  const lines: ParsedStatementLine[] = [];

  for (const block of blocks) {
    const segment = block.split(/<\/STMTTRN>/i)[0] ?? block;
    const trnType = extractTag(segment, 'TRNTYPE').toUpperCase();
    const amountRaw = extractTag(segment, 'TRNAMT');
    const signedCents = parseOfxSignedCents(amountRaw);
    if (signedCents == null) continue;

    const dateRaw = extractTag(segment, 'DTPOSTED') || extractTag(segment, 'DTUSER');
    const transactionDate = parseOfxDate(dateRaw);
    if (!transactionDate) continue;

    const memo = extractTag(segment, 'MEMO');
    const name = extractTag(segment, 'NAME');
    const description = buildDescription(memo, name) || extractTag(segment, 'CHECKNUM') || 'Lançamento';

    const fitId = usefulRef(extractTag(segment, 'FITID'));
    const checkNum = usefulRef(extractTag(segment, 'CHECKNUM'));

    lines.push({
      transactionDate,
      amountCents: Math.abs(signedCents),
      description,
      bankReference: fitId || checkNum,
      externalReference: checkNum || fitId,
      direction: ofxDirection(trnType, signedCents),
    });
  }

  return { bankCode, accountId, lines };
}

export function parseOfxContent(text: string): ParsedStatementLine[] {
  return parseOfxStatement(text).lines;
}
