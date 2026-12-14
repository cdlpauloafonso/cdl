import { getComunicaChatEffectiveConfig } from '../../lib/comunicachat/effective-config.js';
import { sendWhatsAppQrCode, type ComunicaChatOutboundMessage } from '../../lib/comunicachat/client.js';
import { renderMessageTemplate } from './message-template.js';
import type { BroadcastMessageBlock, FirestoreWhatsAppBroadcastRecipientDoc } from './types.js';

export type DispatchResult = { ok: true } | { ok: false; code: 'NOT_CONFIGURED' | 'SEND_FAILED'; message: string };

const MEDIA_TYPES = new Set<ComunicaChatOutboundMessage['type']>(['IMAGE', 'VIDEO', 'AUDIO', 'FILE']);

/**
 * A API do ComunicaChat não tem campo de legenda para IMAGE/VIDEO — uma legenda vira uma
 * mensagem de TEXT logo em seguida.
 */
function buildOutboundMessages(
  blocks: BroadcastMessageBlock[],
  variables: Record<string, string>,
): ComunicaChatOutboundMessage[] {
  const messages: ComunicaChatOutboundMessage[] = [];

  for (const block of blocks) {
    switch (block.type) {
      case 'text':
        messages.push({ type: 'TEXT', text: renderMessageTemplate(block.text, variables) });
        break;
      case 'image':
      case 'video':
        messages.push({ type: block.type === 'image' ? 'IMAGE' : 'VIDEO', url: block.url });
        if (block.caption) {
          messages.push({ type: 'TEXT', text: renderMessageTemplate(block.caption, variables) });
        }
        break;
      case 'audio':
        messages.push({ type: 'AUDIO', url: block.url });
        break;
      case 'document':
        messages.push({ type: 'FILE', url: block.url, fileName: block.fileName });
        break;
      default: {
        const _exhaustive: never = block;
        void _exhaustive;
        break;
      }
    }
  }

  return messages;
}

/** Garante que a URL da mídia é alcançável antes de pedir ao ComunicaChat para baixá-la. */
async function assertMediaUrlReachable(url: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    let res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: controller.signal });
    // Alguns hosts (ex. ImgBB/nginx) rejeitam HEAD — tenta GET parcial.
    if (res.status === 405 || res.status === 501 || res.status === 403) {
      res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { Range: 'bytes=0-0' },
      });
    }
    if (!res.ok) {
      throw new Error(`URL da mídia inacessível (HTTP ${res.status}): ${url}`);
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timeout ao acessar URL da mídia: ${url}`);
    }
    throw err instanceof Error ? err : new Error(`Falha ao acessar URL da mídia: ${url}`);
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dispatchBroadcastMessage(
  tenantId: string,
  messageBlocks: BroadcastMessageBlock[],
  recipient: FirestoreWhatsAppBroadcastRecipientDoc,
): Promise<DispatchResult> {
  const cfg = await getComunicaChatEffectiveConfig(tenantId);
  if (!cfg.providerReady || !cfg.enabled) {
    return { ok: false, code: 'NOT_CONFIGURED', message: 'ComunicaChat não configurado ou desativado.' };
  }

  const messages = buildOutboundMessages(messageBlocks, recipient.variables);
  if (messages.length === 0) {
    return { ok: false, code: 'SEND_FAILED', message: 'Campanha sem mensagens para enviar.' };
  }

  for (const msg of messages) {
    if (MEDIA_TYPES.has(msg.type) && msg.url) {
      try {
        await assertMediaUrlReachable(msg.url);
      } catch (err) {
        return {
          ok: false,
          code: 'SEND_FAILED',
          message: err instanceof Error ? err.message : 'URL da mídia inacessível.',
        };
      }
    }
  }

  // Uma chamada por mensagem: se a imagem falhar, não marcamos o destinatário como
  // "Enviada" só porque o texto anterior passou (comportamento comum em lote).
  for (let i = 0; i < messages.length; i++) {
    const result = await sendWhatsAppQrCode({
      clientToken: cfg.clientToken,
      channelId: cfg.channelId,
      contactId: recipient.contactId,
      contactName: recipient.displayName,
      messages: [messages[i]],
    });

    if (!result.ok) {
      const kind = messages[i].type;
      return {
        ok: false,
        code: 'SEND_FAILED',
        message: `Falha ao enviar ${kind}${i > 0 ? ` (após ${i} mensagem(ns) anteriores)` : ''}: ${result.message}`,
      };
    }

    if (i < messages.length - 1) {
      await sleep(800);
    }
  }

  return { ok: true };
}
