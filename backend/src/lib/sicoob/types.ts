/**
 * Tipos da integração Sicoob.
 *
 * Pix segue o padrão nacional Bacen (alta confiança — documentação pública e estável).
 * Cobrança Bancária V3 (boleto) é específica do Sicoob; os campos abaixo vêm de
 * fontes de terceiros (fóruns de ERP/fiscal), não da documentação oficial, porque o
 * portal do Sicoob é uma SPA que não expõe conteúdo a ferramentas de fetch automatizado.
 * VALIDAR contra o sandbox real antes de habilitar em produção.
 */

export type SicoobEnvironment = 'sandbox' | 'production';

export type SicoobOAuthTokenResponse = {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope: string;
};

// --- Pix (padrão Bacen — /cob) -------------------------------------------------

export type PixCobrancaStatus = 'ATIVA' | 'CONCLUIDA' | 'REMOVIDA_PELO_USUARIO_RECEBEDOR' | 'REMOVIDA_PELO_PSP';

export type CreatePixCobrancaInput = {
  txid: string;
  calendarioExpiracaoSegundos: number;
  valorOriginal: string; // formato Bacen: string decimal com 2 casas, ex. "150.00"
  chave: string; // chave Pix do recebedor (cooperativa/cooperado)
  devedor: { cpf?: string; cnpj?: string; nome: string };
  solicitacaoPagador?: string;
};

export type PixCobrancaResponse = {
  txid: string;
  revisao: number;
  loc?: { id: number; location: string; tipoCob: string };
  location?: string;
  status: PixCobrancaStatus;
  calendario: { criacao: string; expiracao: number };
  valor: { original: string };
  chave: string;
  pixCopiaECola?: string;
};

export type PixWebhookEntry = {
  endToEndId: string;
  txid: string;
  chave: string;
  valor: string;
  horario: string;
  devolucoes?: unknown[];
};

export type PixWebhookPayload = {
  pix: PixWebhookEntry[];
};

// --- Cobrança Bancária V3 (boleto) — melhor esforço, validar contra sandbox ----

export type BoletoSituacao = 'EmAberto' | 'Baixado' | 'Liquidado' | 'Protestado';

/** @todo Validar nomes de campo contra o sandbox real do Sicoob antes de produção. */
export type CreateBoletoInput = {
  numeroCliente: number;
  codigoModalidade: number;
  numeroContaCorrente: number;
  codigoEspecieDocumento: string;
  dataEmissao: string; // YYYY-MM-DD
  nossoNumero?: number;
  seuNumero: string;
  identificacaoBoletoEmpresa?: string;
  valor: number;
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
  gerarPdf?: boolean;
  /** Ativa boleto híbrido (QR Pix embutido) — não implementado nesta rodada. */
  codigoCadastrarPIX?: boolean;
};

/** @todo Validar nomes de campo contra o sandbox real do Sicoob antes de produção. */
export type BoletoResponse = {
  nossoNumero: number;
  seuNumero: string;
  situacao: BoletoSituacao;
  codigoBarras?: string;
  linhaDigitavel?: string;
  qrCodePix?: string;
  pdfBoleto?: string;
};

export type SicoobWebhookEvent = {
  id: string; // derivado do payload (ver buildSicoobEventId) — Sicoob não expõe id de evento estável documentado
  tenantId: string;
  invoiceId: string;
  paymentId?: string;
};
