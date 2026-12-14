import { getComunicaChatEffectiveConfig } from '../../lib/comunicachat/effective-config.js';
import { sendWhatsAppQrCode } from '../../lib/comunicachat/client.js';
import type { CollectionMilestoneCode } from './types.js';

export type CollectionWhatsAppInput = {
  tenantId: string;
  phone: string;
  tradeName: string;
  billingPeriod: string;
  dueDate: string;
  amountLabel: string;
  paymentUrl: string;
  milestoneCode: CollectionMilestoneCode;
};

export type CollectionWhatsAppResult =
  | { ok: true }
  | {
      ok: false;
      code: 'DISABLED' | 'NOT_CONFIGURED' | 'INVALID_PHONE' | 'SEND_FAILED';
      message: string;
    };

/** Normaliza telefone BR para id de contato ComunicaChat (ex.: 5575999999999). */
export function normalizeBrazilWhatsAppId(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (!digits || /^0+$/.test(digits)) return null;

  let normalized = digits;
  if (normalized.length <= 11 && !normalized.startsWith('55')) {
    normalized = `55${normalized}`;
  }

  if (normalized.length < 12 || normalized.length > 13) return null;
  return normalized;
}

function messageTextFor(input: CollectionWhatsAppInput): string {
  const intro =
    input.milestoneCode === 'due_today'
      ? 'Sua mensalidade *vence hoje*.'
      : input.milestoneCode.startsWith('reminder')
        ? 'Lembrete da sua mensalidade CDL.'
        : 'Identificamos pendência na sua mensalidade CDL.';

  return [
    `Olá, ${input.tradeName}!`,
    '',
    intro,
    '',
    `Competência: ${input.billingPeriod}`,
    `Vencimento: ${input.dueDate}`,
    `Valor: ${input.amountLabel}`,
    '',
    `Pague em: ${input.paymentUrl}`,
    '',
    'Link válido por 72 horas.',
  ].join('\n');
}

export async function sendCollectionWhatsApp(
  input: CollectionWhatsAppInput,
): Promise<CollectionWhatsAppResult> {
  const cfg = await getComunicaChatEffectiveConfig(input.tenantId);
  if (!cfg.enabled) {
    return { ok: false, code: 'DISABLED', message: 'WhatsApp desativado para esta entidade.' };
  }
  if (!cfg.providerReady) {
    return { ok: false, code: 'NOT_CONFIGURED', message: 'ComunicaChat não configurado.' };
  }

  const contactId = normalizeBrazilWhatsAppId(input.phone);
  if (!contactId) {
    return { ok: false, code: 'INVALID_PHONE', message: 'Telefone do associado inválido.' };
  }

  const result = await sendWhatsAppQrCode({
    clientToken: cfg.clientToken,
    channelId: cfg.channelId,
    contactId,
    contactName: input.tradeName,
    messages: [{ type: 'TEXT', text: messageTextFor(input) }],
  });

  if (!result.ok) {
    console.error('[collections-whatsapp] ComunicaChat:', result.message);
    return { ok: false, code: 'SEND_FAILED', message: result.message };
  }

  return { ok: true };
}
