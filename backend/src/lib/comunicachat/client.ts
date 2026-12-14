const API_BASE = 'https://api.mz-wlpartners.com/v2';

export type ComunicaChatMessageType = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';

export type ComunicaChatOutboundMessage = {
  type: ComunicaChatMessageType;
  text?: string;
  url?: string;
  fileName?: string;
};

export type SendWhatsAppQrCodeInput = {
  clientToken: string;
  channelId: string;
  contactId: string;
  contactName: string;
  messages: ComunicaChatOutboundMessage[];
};

export type SendWhatsAppQrCodeResult =
  | { ok: true }
  | { ok: false; status?: number; message: string };

export type ValidateTokenResult =
  | { ok: true; id?: number; name?: string }
  | { ok: false; status?: number; message: string };

export async function validateComunicaChatToken(clientToken: string): Promise<ValidateTokenResult> {
  try {
    const res = await fetch(`${API_BASE}/client-token/validate`, {
      method: 'GET',
      headers: { 'client-token': clientToken },
    });
    const body = (await res.json().catch(() => ({}))) as { id?: number; name?: string; message?: string };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: body.message || `Token inválido (HTTP ${res.status}).`,
      };
    }
    return { ok: true, id: body.id, name: body.name };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Falha ao contactar ComunicaChat.',
    };
  }
}

/** Envia mensagem via bot conectado por QR Code (plano API Completa). */
export async function sendWhatsAppQrCode(
  input: SendWhatsAppQrCodeInput,
): Promise<SendWhatsAppQrCodeResult> {
  try {
    const res = await fetch(`${API_BASE}/messages/wa/qrcode`, {
      method: 'POST',
      headers: {
        'client-token': input.clientToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        channel: { id: input.channelId, type: 'WHATSAPP' },
        contact: { id: input.contactId, name: input.contactName },
        messages: input.messages,
      }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      return {
        ok: false,
        status: res.status,
        message: body.message || `Falha ao enviar WhatsApp (HTTP ${res.status}).`,
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Falha ao contactar ComunicaChat.',
    };
  }
}
