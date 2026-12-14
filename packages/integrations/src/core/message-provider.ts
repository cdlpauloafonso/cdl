import type { IntegrationContext } from './types.js';
import type { IntegrationProvider } from './integration-provider.js';

export type MessageChannel = 'email' | 'whatsapp' | 'sms' | 'push';

export interface SendMessageParams {
  channel: MessageChannel;
  to: string;
  subject?: string;
  bodyText?: string;
  bodyHtml?: string;
  templateKey?: string;
  templateData?: Record<string, string>;
  /** Referência interna (cobrança, inscrição) */
  referenceType?: string;
  referenceId?: string;
}

export interface SendMessageResult {
  ok: boolean;
  externalMessageId?: string;
  error?: string;
}

/**
 * Envio de mensagens ao usuário final (interações).
 * Deve respeitar consentimento LGPD e templates por tenant.
 */
export interface MessageProvider extends IntegrationProvider {
  send(ctx: IntegrationContext, params: SendMessageParams): Promise<SendMessageResult>;
}
