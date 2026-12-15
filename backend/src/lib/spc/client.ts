import type { SpcEnvironment, SpcRuntimeConfig } from './integration-store.js';

export const SPC_CONSULTA_URL_HOMOLOG =
  'https://treinamento.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao';
export const SPC_CONSULTA_URL_PROD = 'https://api.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao';

export function consultaUrlForEnvironment(environment: SpcEnvironment): string {
  return environment === 'prod' ? SPC_CONSULTA_URL_PROD : SPC_CONSULTA_URL_HOMOLOG;
}

export function buildSpcBasicAuthHeader(username: string, password: string): string {
  const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

export type SpcConsultaRequestBody = {
  codigoProduto: string;
  tipoConsumidor: 'F' | 'J';
  documentoConsumidor: string;
  codigoInsumoOpcional: number[];
};

export class SpcApiError extends Error {
  readonly status: number;
  readonly bodySnippet: string;

  constructor(message: string, status: number, bodySnippet: string) {
    super(message);
    this.name = 'SpcApiError';
    this.status = status;
    this.bodySnippet = bodySnippet;
  }
}

function sanitizeResponseSnippet(text: string, maxLen = 240): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen)}…`;
}

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string }
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

export async function runSpcConsulta(
  config: Pick<SpcRuntimeConfig, 'environment' | 'username' | 'password'>,
  body: SpcConsultaRequestBody,
  fetchImpl: FetchLike = globalThis.fetch.bind(globalThis) as FetchLike
): Promise<unknown> {
  const url = consultaUrlForEnvironment(config.environment);
  const authorization = buildSpcBasicAuthHeader(config.username, config.password);

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: authorization,
    },
    body: JSON.stringify(body),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new SpcApiError(
      `SPC retornou HTTP ${res.status}`,
      res.status,
      sanitizeResponseSnippet(rawText)
    );
  }

  if (!rawText.trim()) {
    return {};
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new SpcApiError('Resposta SPC não é JSON válido', res.status, sanitizeResponseSnippet(rawText));
  }
}