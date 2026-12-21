import { SicoobApiError, sicoobRequest } from './client.js';
import type { SicoobEffectiveConfig } from './config.js';
import type { ParsedStatementLine } from '../../modules/reconciliation/types.js';

export type SicoobExtratoTransacao = {
  transactionId?: string;
  tipo?: string;
  valor?: number | string;
  data?: string;
  dataLote?: string;
  descricao?: string;
  numeroDocumento?: string;
  cpfCnpj?: string;
  descInfComplementar?: string;
};

export type SicoobExtratoResultado = {
  saldoAtual?: number;
  saldoAnterior?: number;
  transacoes?: SicoobExtratoTransacao[];
};

const STATEMENT_SCOPE_SETS = [['cco_consulta'], ['cco_extrato', 'cco_saldo'], ['cco_extrato']];

export function parseSicoobExtratoPeriod(mes: number, ano: number): { mes: number; ano: number } {
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
    throw new Error('Informe um mês entre 1 e 12.');
  }
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    throw new Error('Informe um ano válido.');
  }
  return { mes, ano };
}

function daysInMonth(mes: number, ano: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

function parseMoneyToCents(raw: number | string | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(Math.abs(raw) * 100);
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;
  const val = Number(normalized);
  if (!Number.isFinite(val)) return null;
  return Math.round(Math.abs(val) * 100);
}

function parseStatementDate(raw: string | undefined): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return null;
}

function isCredit(tipo: string | undefined, valor: number | string | undefined): boolean {
  const kind = String(tipo ?? '').trim().toUpperCase();
  if (kind === 'CREDITO' || kind === 'CRÉDITO' || kind === 'C' || kind === 'CREDIT') return true;
  if (kind === 'DEBITO' || kind === 'DÉBITO' || kind === 'D' || kind === 'DEBIT') return false;
  if (typeof valor === 'number') return valor > 0;
  if (typeof valor === 'string') return !valor.trim().startsWith('-');
  return false;
}

function joinDescription(tx: SicoobExtratoTransacao): string {
  const parts = [tx.descricao, tx.descInfComplementar, tx.cpfCnpj]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean);
  return parts.join(' · ') || 'Crédito';
}

export function mapSicoobExtratoToStatementLines(
  payload: SicoobExtratoResultado | { resultado?: SicoobExtratoResultado } | null | undefined,
): ParsedStatementLine[] {
  const resultado =
    payload && 'resultado' in payload && payload.resultado
      ? payload.resultado
      : (payload as SicoobExtratoResultado | null | undefined);
  const transacoes = resultado?.transacoes ?? [];
  const lines: ParsedStatementLine[] = [];

  for (const tx of transacoes) {
    if (!isCredit(tx.tipo, tx.valor)) continue;
    const amountCents = parseMoneyToCents(tx.valor);
    const transactionDate = parseStatementDate(tx.data) ?? parseStatementDate(tx.dataLote);
    if (amountCents == null || amountCents <= 0 || !transactionDate) continue;

    const transactionId = String(tx.transactionId ?? '').trim() || undefined;
    const documento = String(tx.numeroDocumento ?? '').trim() || undefined;

    lines.push({
      transactionDate,
      amountCents,
      description: joinDescription(tx),
      bankReference: transactionId || documento,
      externalReference: documento || transactionId,
    });
  }

  return lines;
}

function unwrapExtrato(payload: unknown): SicoobExtratoResultado {
  if (!payload || typeof payload !== 'object') return {};
  const data = payload as { resultado?: SicoobExtratoResultado } & SicoobExtratoResultado;
  return data.resultado ?? data;
}

export async function fetchSicoobExtrato(
  config: SicoobEffectiveConfig,
  mes: number,
  ano: number,
): Promise<{ resultado: SicoobExtratoResultado; lines: ParsedStatementLine[] }> {
  if (!config.numeroContaCorrente) {
    throw new Error('Informe o número da conta corrente na integração Sicoob.');
  }

  const period = parseSicoobExtratoPeriod(mes, ano);
  const params = new URLSearchParams({
    numeroContaCorrente: String(config.numeroContaCorrente),
    diaInicial: '1',
    diaFinal: String(daysInMonth(period.mes, period.ano)),
    agruparCNAB: 'false',
  });
  const path = `/conta-corrente/v4/extrato/${period.mes}/${period.ano}?${params.toString()}`;

  let lastError: unknown;
  for (const scopes of STATEMENT_SCOPE_SETS) {
    try {
      const payload = await sicoobRequest<unknown>('GET', path, config, undefined, { scopes });
      const resultado = unwrapExtrato(payload);
      return { resultado, lines: mapSicoobExtratoToStatementLines(resultado) };
    } catch (err) {
      lastError = err;
      const scopeDenied =
        err instanceof SicoobApiError &&
        (err.status === 401 ||
          err.status === 403 ||
          /scope|escopo/i.test(`${err.message} ${JSON.stringify(err.body ?? '')}`));
      if (!scopeDenied) break;
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'Falha ao consultar o extrato Sicoob.';
  throw new Error(
    `${message} Confirme no portal Developers se a API Conta Corrente está autorizada (escopo cco_consulta ou cco_extrato).`,
  );
}
