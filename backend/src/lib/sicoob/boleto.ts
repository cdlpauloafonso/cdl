/**
 * Cobrança Bancária V3 (boleto) — confirmado contra a collection Postman oficial do Sicoob
 * (docs/integrations/SICOOB/API-Cobranca-Bancaria-Sicoob-V3-3.postman_collection). Path,
 * autenticação (escopos `boletos_inclusao`/`boletos_consulta`/`boletos_alteracao`, URL de token)
 * e o formato de request/response batem com essa fonte oficial — não é mais melhor-esforço.
 */
import { sicoobRequest } from './client.js';
import type { SicoobEffectiveConfig } from './config.js';
import type { BoletoResponse, CreateBoletoInput, SicoobBoletoApiResponse, SicoobBoletoResultado } from './types.js';

function toBoletoResponse(resultado: SicoobBoletoResultado): BoletoResponse {
  return {
    nossoNumero: resultado.nossoNumero,
    seuNumero: resultado.seuNumero,
    situacao: resultado.situacaoBoleto,
    codigoBarras: resultado.codigoBarras,
    linhaDigitavel: resultado.linhaDigitavel,
    qrCodePix: resultado.qrCode,
    pdfBoleto: resultado.pdfBoleto,
  };
}

export async function createBoleto(
  config: SicoobEffectiveConfig,
  input: {
    seuNumero: string;
    amountCents: number;
    dataVencimento: string; // YYYY-MM-DD
    pagador: {
      numeroCpfCnpj: string;
      nome: string;
      endereco: string;
      bairro: string;
      cidade: string;
      cep: string;
      uf: string;
      email?: string;
    };
    mensagensInstrucao?: string[];
  },
): Promise<BoletoResponse> {
  if (!config.numeroCliente || !config.numeroContaCorrente || !config.codigoModalidade) {
    throw new Error('SICOOB_BOLETO_ACCOUNT_NOT_CONFIGURED');
  }

  const body: CreateBoletoInput = {
    numeroCliente: config.numeroCliente,
    codigoModalidade: config.codigoModalidade,
    numeroContaCorrente: config.numeroContaCorrente,
    codigoEspecieDocumento: 'DM',
    dataEmissao: new Date().toISOString().slice(0, 10),
    seuNumero: input.seuNumero,
    valor: input.amountCents / 100,
    dataVencimento: input.dataVencimento,
    numeroParcela: 1,
    identificacaoEmissaoBoleto: 1,
    identificacaoDistribuicaoBoleto: 1,
    tipoDesconto: 0,
    tipoMulta: 0,
    tipoJurosMora: 3,
    codigoNegativacao: 3,
    codigoProtesto: 3,
    pagador: input.pagador,
    // Campo obrigatoriamente ausente (não null) quando não usado — sicoobRequest usa
    // JSON.stringify, que já omite chaves com valor undefined.
    mensagensInstrucao: input.mensagensInstrucao,
    gerarPdf: true,
  };

  const res = await sicoobRequest<SicoobBoletoApiResponse>(
    'POST',
    '/cobranca-bancaria/v3/boletos',
    config,
    body as unknown as Record<string, unknown>,
  );
  return toBoletoResponse(res.resultado);
}

/** `nossoNumero` é query param, não segmento de path (confirmado na collection oficial). */
export async function getBoletoByNossoNumero(config: SicoobEffectiveConfig, nossoNumero: number): Promise<BoletoResponse> {
  const params = new URLSearchParams({
    numeroCliente: String(config.numeroCliente),
    codigoModalidade: String(config.codigoModalidade),
    nossoNumero: String(nossoNumero),
  });
  const res = await sicoobRequest<SicoobBoletoApiResponse | null>(
    'GET',
    `/cobranca-bancaria/v3/boletos?${params.toString()}`,
    config,
  );
  if (!res?.resultado) throw new Error('Sicoob não devolveu este boleto.');
  return toBoletoResponse(res.resultado);
}

/** Comanda a baixa no banco. O título deixa de poder ser pago. Resposta oficial: 204 sem corpo. */
export async function baixarBoleto(config: SicoobEffectiveConfig, nossoNumero: number): Promise<void> {
  if (!config.numeroCliente || !config.codigoModalidade) {
    throw new Error('SICOOB_BOLETO_ACCOUNT_NOT_CONFIGURED');
  }
  await sicoobRequest<unknown>(
    'POST',
    `/cobranca-bancaria/v3/boletos/${nossoNumero}/baixar`,
    config,
    {
      numeroCliente: config.numeroCliente,
      codigoModalidade: config.codigoModalidade,
    },
  );
}

/** Segunda via com PDF em base64. `nossoNumero` basta; linha e código de barras são alternativos. */
export async function getBoletoSegundaVia(
  config: SicoobEffectiveConfig,
  nossoNumero: number,
): Promise<BoletoResponse> {
  if (!config.numeroCliente || !config.codigoModalidade) {
    throw new Error('SICOOB_BOLETO_ACCOUNT_NOT_CONFIGURED');
  }
  const params = new URLSearchParams({
    numeroCliente: String(config.numeroCliente),
    codigoModalidade: String(config.codigoModalidade),
    nossoNumero: String(nossoNumero),
    gerarPdf: 'true',
  });
  const res = await sicoobRequest<SicoobBoletoApiResponse | null>(
    'GET',
    `/cobranca-bancaria/v3/boletos/segunda-via?${params.toString()}`,
    config,
  );
  if (!res?.resultado) throw new Error('Sicoob não devolveu a segunda via deste boleto.');
  return toBoletoResponse(res.resultado);
}

export type SicoobBoletoListItem = {
  nossoNumero: number;
  seuNumero?: string;
  valor?: number;
  dataVencimento?: string;
  linhaDigitavel?: string;
  codigoBarras?: string;
  situacaoBoleto?: string;
  qrCode?: string;
};

/** 1 = em aberto, 2 = baixado, 3 = liquidado (collection oficial). */
export async function listBoletosByPagador(
  config: SicoobEffectiveConfig,
  input: { documento: string; dataInicio: string; dataFim: string; codigoSituacao?: number },
): Promise<SicoobBoletoListItem[]> {
  if (!config.numeroCliente || !config.codigoModalidade) {
    throw new Error('SICOOB_BOLETO_ACCOUNT_NOT_CONFIGURED');
  }
  const documento = input.documento.replace(/\D/g, '');
  const params = new URLSearchParams({
    numeroCliente: String(config.numeroCliente),
    dataInicio: input.dataInicio,
    dataFim: input.dataFim,
    numeroCpfCnpj: documento,
  });
  const situacao = String(input.codigoSituacao ?? 1);
  params.set('codigoSituacao', situacao);
  params.set('codigoSituação', situacao);
  const res = await sicoobRequest<
    { resultado?: SicoobBoletoListItem[] | SicoobBoletoListItem | null } | SicoobBoletoListItem[] | null
  >(
    'GET',
    `/cobranca-bancaria/v3/pagadores/${documento}/boletos?${params.toString()}`,
    config,
  );
  if (res == null) return [];
  if (Array.isArray(res)) return res;
  const raw = res.resultado;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}
