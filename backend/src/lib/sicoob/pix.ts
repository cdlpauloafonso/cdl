import { sicoobRequest } from './client.js';
import type { SicoobEffectiveConfig } from './config.js';
import type { CreatePixCobrancaInput, PixCobrancaResponse } from './types.js';

/** API Pix do Sicoob (padrão Bacen) fica sob este prefixo, tanto em produção quanto no sandbox. */
const PIX_API_PREFIX = '/pix/api/v2';

function cobPath(txid: string): string {
  return `${PIX_API_PREFIX}/cob/${encodeURIComponent(txid)}`;
}

/**
 * Bacen exige txid alfanumérico entre 26 e 35 caracteres. Gera de forma determinística
 * a partir do tenantId+invoiceId, então reemitir para a mesma fatura reaproveita o txid
 * (mesma lógica de idempotência que o Asaas faz via `idempotencyKey`).
 */
export function buildPixTxId(tenantId: string, invoiceId: string): string {
  const raw = `sb${tenantId}${invoiceId}`.replace(/[^a-zA-Z0-9]/g, '');
  return raw.length >= 26 ? raw.slice(0, 35) : raw.padEnd(26, '0');
}

/** Sicoob devolve o copia-e-cola em `brcode`; o padrão Bacen usa `pixCopiaECola`. */
export function pixCopyPasteOf(cobranca: PixCobrancaResponse): string {
  return (cobranca.pixCopiaECola || cobranca.brcode || '').trim();
}

export async function createPixCobranca(
  config: SicoobEffectiveConfig,
  input: {
    txid: string;
    amountCents: number;
    devedor: { cpf?: string; cnpj?: string; nome: string };
    solicitacaoPagador?: string;
    expiracaoSegundos?: number;
  },
): Promise<PixCobrancaResponse> {
  if (!config.pixKey) throw new Error('SICOOB_PIX_KEY_NOT_CONFIGURED');

  const body: CreatePixCobrancaInput = {
    calendario: { expiracao: input.expiracaoSegundos ?? 86_400 },
    devedor: input.devedor,
    valor: { original: (input.amountCents / 100).toFixed(2) },
    chave: config.pixKey,
    // Bacen limita a 140 caracteres.
    solicitacaoPagador: input.solicitacaoPagador?.slice(0, 140),
  };

  const cobranca = await sicoobRequest<PixCobrancaResponse>(
    'PUT',
    cobPath(input.txid),
    config,
    body as unknown as Record<string, unknown>,
  );
  return { ...cobranca, pixCopiaECola: pixCopyPasteOf(cobranca) };
}

export async function getPixCobranca(config: SicoobEffectiveConfig, txid: string): Promise<PixCobrancaResponse> {
  const cobranca = await sicoobRequest<PixCobrancaResponse>('GET', cobPath(txid), config);
  return { ...cobranca, pixCopiaECola: pixCopyPasteOf(cobranca) };
}

/** Remove a cobrança no PSP: o QR deixa de aceitar pagamento. */
export async function cancelPixCobranca(config: SicoobEffectiveConfig, txid: string): Promise<void> {
  await sicoobRequest<PixCobrancaResponse>('PATCH', cobPath(txid), config, {
    status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR',
  });
}
