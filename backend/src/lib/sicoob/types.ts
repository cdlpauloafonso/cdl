/**
 * Tipos da integração Sicoob.
 *
 * Pix segue o padrão nacional Bacen (alta confiança — documentação pública e estável).
 * Cobrança Bancária V3 (boleto) é específica do Sicoob; campos alinhados ao Converge /
 * collection Postman oficial. VALIDAR contra o sandbox real antes de habilitar em produção.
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
  calendario: { expiracao: number };
  devedor: { cpf?: string; cnpj?: string; nome: string };
  valor: { original: string }; // formato Bacen: string decimal com 2 casas, ex. "150.00"
  chave: string; // chave Pix do recebedor (cooperativa/cooperado)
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
  brcode?: string;
  /** Presente quando a cobrança foi paga (status CONCLUIDA). */
  pix?: PixWebhookEntry[];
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

// --- Cobrança Bancária V3 (boleto) — alinhado ao Converge / Postman Sicoob ----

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
  /** Parcela do título. Boleto avulso usa 1. */
  numeroParcela: number;
  /** 1 = banco emite, 2 = cliente emite. */
  identificacaoEmissaoBoleto: 1 | 2;
  /** 1 = banco distribui, 2 = cliente distribui. */
  identificacaoDistribuicaoBoleto: 1 | 2;
  /** 0 = sem desconto. */
  tipoDesconto: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  /** 0 = isento, 1 = valor fixo, 2 = percentual. */
  tipoMulta: 0 | 1 | 2;
  /** 1 = valor por dia, 2 = taxa mensal, 3 = isento. */
  tipoJurosMora: 1 | 2 | 3;
  /** 2 = negativar dias úteis, 3 = não negativar. */
  codigoNegativacao: 2 | 3;
  /** 1 = protestar dias corridos, 2 = dias úteis, 3 = não protestar. */
  codigoProtesto: 1 | 2 | 3;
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
  /**
   * Ativa boleto híbrido (QR Pix embutido).
   * 0 = Padrão · 1 = Com Pix · 2 = Sem Pix.
   */
  codigoCadastrarPIX?: 0 | 1 | 2;
};

/**
 * Resposta bruta envelopada `{ resultado }` da API Sicoob.
 */
export type SicoobBoletoResultado = {
  numeroCliente: number;
  codigoModalidade: number;
  numeroContaCorrente: number;
  nossoNumero: number;
  seuNumero: string;
  codigoBarras?: string;
  linhaDigitavel?: string;
  valor: number;
  dataVencimento: string;
  situacaoBoleto?: BoletoSituacao;
  pdfBoleto?: string;
  qrCode?: string;
};

export type SicoobBoletoApiResponse = {
  resultado: SicoobBoletoResultado;
};

export type BoletoResponse = {
  nossoNumero: number;
  seuNumero: string;
  situacao?: BoletoSituacao;
  codigoBarras?: string;
  linhaDigitavel?: string;
  qrCodePix?: string;
  pdfBoleto?: string;
};

export type SicoobWebhookEvent = {
  id: string; // derivado do payload (ver buildSicoobEventId)
  tenantId: string;
  invoiceId: string;
  paymentId?: string;
};
