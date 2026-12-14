/**
 * Cobrança Bancária V3 (boleto) — melhor esforço, NÃO validado contra a documentação
 * oficial do Sicoob (portal é uma SPA sem conteúdo acessível a ferramentas de fetch).
 * Campos vieram de fóruns de integração de ERPs/software fiscal (ex.: comunidade ACBr).
 *
 * @todo Validar todos os nomes de campo e o path exato contra o sandbox real antes
 * de habilitar em produção. Isolado neste arquivo de propósito para facilitar a correção.
 */
import { sicoobRequest } from './client.js';
import type { SicoobEffectiveConfig } from './config.js';
import type { BoletoResponse, CreateBoletoInput } from './types.js';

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
    pagador: input.pagador,
    mensagensInstrucao: input.mensagensInstrucao,
    gerarPdf: true,
  };

  return sicoobRequest<BoletoResponse>('POST', '/cobranca-bancaria/v3/boletos', config, body as unknown as Record<string, unknown>);
}

export async function getBoletoByNossoNumero(config: SicoobEffectiveConfig, nossoNumero: number): Promise<BoletoResponse> {
  return sicoobRequest<BoletoResponse>(
    'GET',
    `/cobranca-bancaria/v3/boletos/${nossoNumero}?numeroCliente=${config.numeroCliente}`,
    config,
  );
}
