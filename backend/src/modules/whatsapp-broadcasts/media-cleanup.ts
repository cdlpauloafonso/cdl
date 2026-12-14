import fs from 'node:fs/promises';
import path from 'node:path';

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? './uploads';

/** Tempo de retenção após a campanha concluir — o PSP pode baixar a URL com atraso. */
const MEDIA_RETAIN_MS = 6 * 60 * 60 * 1000;

const pendingCleanups = new Map<string, NodeJS.Timeout>();

export function broadcastMediaDir(broadcastId: string): string {
  return path.join(UPLOAD_DIR, 'whatsapp-broadcasts', broadcastId);
}

/** Apaga os anexos temporários de uma campanha. */
export async function deleteBroadcastMediaDir(broadcastId: string): Promise<void> {
  try {
    await fs.rm(broadcastMediaDir(broadcastId), { recursive: true, force: true });
  } catch (err) {
    console.error(`[whatsapp-broadcasts] falha ao limpar mídia (broadcast=${broadcastId}):`, err);
  }
}

/**
 * Agenda a limpeza sem apagar na hora do "completed".
 * Se o processo reiniciar antes do timer, a pasta fica até um cleanup manual/próximo deploy —
 * aceitável vs. imagem sumindo antes do WhatsApp baixar.
 */
export function scheduleBroadcastMediaCleanup(broadcastId: string, delayMs = MEDIA_RETAIN_MS): void {
  const existing = pendingCleanups.get(broadcastId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    pendingCleanups.delete(broadcastId);
    void deleteBroadcastMediaDir(broadcastId);
  }, delayMs);

  // Não impedir o Node de encerrar por causa do timer (PM2 restart / deploy).
  if (typeof timer.unref === 'function') timer.unref();
  pendingCleanups.set(broadcastId, timer);
}
