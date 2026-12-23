import { SicoobApiError, sicoobRequest } from './client.js';
import type { SicoobEffectiveConfig } from './config.js';
import type { ParsedStatementLine } from '../../modules/reconciliation/types.js';

export type SicoobExtratoTransacao = {
  transactionId?: string;
  tipo?: string;
  tipoTransacao?: string;
  tipoLancamento?: string;
  creditDebitType?: string;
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

export type SicoobExtratoSlice = {
  mes: number;
  ano: number;
  diaInicial: number;
  diaFinal: number;
};

function parseIsoDate(value: string): { ano: number; mes: number; dia: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) throw new Error('Informe o período no formato AAAA-MM-DD.');
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  parseSicoobExtratoPeriod(mes, ano);
  const lastDay = daysInMonth(mes, ano);
  if (dia < 1 || dia > lastDay) throw new Error('Informe um dia válido para o período.');
  return { ano, mes, dia };
}

/** O Sicoob consulta um mês por vez; um período maior vira uma fatia por mês. */
export function splitSicoobExtratoRange(dataInicio: string, dataFim: string): SicoobExtratoSlice[] {
  const start = parseIsoDate(dataInicio);
  const end = parseIsoDate(dataFim);
  const startKey = `${dataInicio.slice(0, 10)}`;
  const endKey = `${dataFim.slice(0, 10)}`;
  if (startKey > endKey) throw new Error('O período inicial não pode ser depois do período final.');

  const slices: SicoobExtratoSlice[] = [];
  let ano = start.ano;
  let mes = start.mes;
  while (ano < end.ano || (ano === end.ano && mes <= end.mes)) {
    const diaInicial = ano === start.ano && mes === start.mes ? start.dia : 1;
    const diaFinal = ano === end.ano && mes === end.mes ? end.dia : daysInMonth(mes, ano);
    slices.push({ mes, ano, diaInicial, diaFinal });
    mes += 1;
    if (mes > 12) {
      mes = 1;
      ano += 1;
    }
  }
  return slices;
}

export function sicoobExtratoFileName(slices: SicoobExtratoSlice[]): string {
  const first = slices[0];
  const last = slices[slices.length - 1];
  if (!first || !last) return 'sicoob-extrato';
  const start = `${first.ano}-${String(first.mes).padStart(2, '0')}-${String(first.diaInicial).padStart(2, '0')}`;
  const end = `${last.ano}-${String(last.mes).padStart(2, '0')}-${String(last.diaFinal).padStart(2, '0')}`;
  return start === end ? `sicoob-extrato-${start}` : `sicoob-extrato-${start}-a-${end}`;
}

export function sicoobMonthFileName(mes: number, ano: number): string {
  return `sicoob-extrato-${ano}-${String(mes).padStart(2, '0')}`;
}

/** Mês inteiro usa o mesmo nome da busca mensal, para a nova consulta atualizar a importação. */
export function sicoobImportFileName(dataInicio: string, dataFim: string): string {
  const slices = splitSicoobExtratoRange(dataInicio, dataFim);
  const only = slices.length === 1 ? slices[0] : undefined;
  if (only && only.diaInicial === 1 && only.diaFinal === daysInMonth(only.mes, only.ano)) {
    return sicoobMonthFileName(only.mes, only.ano);
  }
  return sicoobExtratoFileName(slices);
}

function daysInMonth(mes: number, ano: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

function parseSignedMoney(raw: number | string | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;
  const val = Number(normalized);
  if (!Number.isFinite(val)) return null;
  return val;
}

function parseMoneyToCents(raw: number | string | undefined): number | null {
  const val = parseSignedMoney(raw);
  if (val == null) return null;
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

function normalizeKind(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toUpperCase();
}

function directionFromTipo(tipo: string | undefined): 'credit' | 'debit' | null {
  const kind = normalizeKind(String(tipo ?? ''));
  if (!kind) return null;
  if (kind === 'CREDITO' || kind === 'C' || kind === 'CREDIT' || kind === 'ENTRADA') return 'credit';
  if (kind === 'DEBITO' || kind === 'D' || kind === 'DEBIT' || kind === 'SAIDA') return 'debit';
  return null;
}

function transactionTipo(tx: SicoobExtratoTransacao): string {
  return String(tx.tipo ?? tx.tipoTransacao ?? tx.tipoLancamento ?? tx.creditDebitType ?? '').trim();
}

/** No extrato Sicoob o valor vem positivo; a direção fica no tipo. Sem tipo, só o sinal negativo indica débito. */
function statementDirection(
  tipo: string | undefined,
  valor: number | string | undefined,
): 'credit' | 'debit' | null {
  const fromTipo = directionFromTipo(tipo);
  if (fromTipo) return fromTipo;
  const signed = parseSignedMoney(valor);
  if (signed != null && signed < 0) return 'debit';
  return null;
}

function joinDescription(tx: SicoobExtratoTransacao): string {
  const parts = [tx.descricao, tx.descInfComplementar, tx.cpfCnpj]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean);
  return parts.join(' · ') || 'Lançamento';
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
    const direction = statementDirection(transactionTipo(tx), tx.valor);
    if (!direction) continue;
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
      direction,
    });
  }

  return lines;
}

function unwrapExtrato(payload: unknown): SicoobExtratoResultado {
  if (!payload || typeof payload !== 'object') return {};
  const data = payload as { resultado?: SicoobExtratoResultado } & SicoobExtratoResultado;
  return data.resultado ?? data;
}

async function fetchSicoobExtratoSlice(
  config: SicoobEffectiveConfig,
  slice: SicoobExtratoSlice,
): Promise<{ resultado: SicoobExtratoResultado; lines: ParsedStatementLine[] }> {
  const params = new URLSearchParams({
    numeroContaCorrente: String(config.numeroContaCorrente),
    diaInicial: String(slice.diaInicial),
    diaFinal: String(slice.diaFinal),
    agruparCNAB: 'false',
  });
  const path = `/conta-corrente/v4/extrato/${slice.mes}/${slice.ano}?${params.toString()}`;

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

export async function fetchSicoobExtrato(
  config: SicoobEffectiveConfig,
  mes: number,
  ano: number,
  diaInicial = 1,
  diaFinal?: number,
): Promise<{ resultado: SicoobExtratoResultado; lines: ParsedStatementLine[] }> {
  if (!config.numeroContaCorrente) {
    throw new Error('Informe o número da conta corrente na integração Sicoob.');
  }

  const period = parseSicoobExtratoPeriod(mes, ano);
  const lastDay = daysInMonth(period.mes, period.ano);
  const startDay = diaInicial;
  const endDay = diaFinal ?? lastDay;
  if (startDay < 1 || endDay > lastDay || startDay > endDay) {
    throw new Error('Informe um intervalo de dias válido para o mês.');
  }

  return fetchSicoobExtratoSlice(config, {
    mes: period.mes,
    ano: period.ano,
    diaInicial: startDay,
    diaFinal: endDay,
  });
}

export async function fetchSicoobExtratoRange(
  config: SicoobEffectiveConfig,
  dataInicio: string,
  dataFim: string,
): Promise<{ lines: ParsedStatementLine[]; fileName: string }> {
  if (!config.numeroContaCorrente) {
    throw new Error('Informe o número da conta corrente na integração Sicoob.');
  }

  const slices = splitSicoobExtratoRange(dataInicio, dataFim);
  const start = dataInicio <= dataFim ? dataInicio : dataFim;
  const end = dataInicio <= dataFim ? dataFim : dataInicio;
  const lines: ParsedStatementLine[] = [];
  for (const slice of slices) {
    const extrato = await fetchSicoobExtratoSlice(config, slice);
    lines.push(
      ...extrato.lines.filter((line) => line.transactionDate >= start && line.transactionDate <= end),
    );
  }
  return { lines, fileName: sicoobImportFileName(start, end) };
}
