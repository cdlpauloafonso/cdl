import { sicoobRequest } from './client.js';
import type { SicoobEffectiveConfig } from './config.js';
import type { CreatePixCobrancaInput, PixCobrancaResponse } from './types.js';

/**
 * Bacen exige txid alfanumérico entre 26 e 35 caracteres. Gera de forma determinística
 * a partir do tenantId+invoiceId, então reemitir para a mesma fatura reaproveita o txid
 * (mesma lógica de idempotência que o Asaas faz via `idempotencyKey`).
 */
export function buildPixTxId(tenantId: string, invoiceId: string): string {
  const raw = `sb${tenantId}${invoiceId}`.replace(/[^a-zA-Z0-9]/g, '');
  return raw.length >= 26 ? raw.slice(0, 35) : raw.padEnd(26, '0');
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
    txid: input.txid,
    calendarioExpiracaoSegundos: input.expiracaoSegundos ?? 86_400,
    valorOriginal: (input.amountCents / 100).toFixed(2),
    chave: config.pixKey,
    devedor: input.devedor,
    solicitacaoPagador: input.solicitacaoPagador,
  };

  return sicoobRequest<PixCobrancaResponse>('PUT', `/cob/${encodeURIComponent(input.txid)}`, config, body as unknown as Record<string, unknown>);
}

export async function getPixCobranca(config: SicoobEffectiveConfig, txid: string): Promise<PixCobrancaResponse> {
  return sicoobRequest<PixCobrancaResponse>('GET', `/cob/${encodeURIComponent(txid)}`, config);
}
