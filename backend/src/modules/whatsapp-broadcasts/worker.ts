/**
 * Motor de envio das campanhas WhatsApp. Roda como um tick leve dentro do próprio
 * processo Express (ver `startBroadcastWorker` em index.ts) em vez de um processo/cron
 * separado — o intervalo entre mensagens (20–60s por padrão) é curto demais para um cron
 * do aaPanel, e o estado inteiro fica no Firestore (não em memória), então um restart do
 * PM2 no meio de uma campanha "sending" retoma sozinho no próximo tick, sem duplicar nem
 * perder envios.
 *
 * Pacing: o delay aleatório é controlado por campanha via `nextSendEligibleAt` no doc do
 * broadcast (não por destinatário) — a cada tick, no máximo 1 mensagem sai por campanha
 * "sending", e só se `nextSendEligibleAt` já passou.
 */
import {
  incrementBroadcastCounters,
  listSendingBroadcasts,
  setBroadcastNextEligible,
  setBroadcastStatus,
} from './broadcast-repository.js';
import { findNextPendingRecipient, markRecipientFailed, markRecipientSent } from './recipient-repository.js';
import { dispatchBroadcastMessage } from './dispatcher.js';
import { scheduleBroadcastMediaCleanup } from './media-cleanup.js';
import type { FirestoreWhatsAppBroadcastDoc } from './types.js';

let tickRunning = false;

function randomDelaySeconds(minSec: number, maxSec: number): number {
  const min = Math.max(1, minSec);
  const max = Math.max(min, maxSec);
  return min + Math.random() * (max - min);
}

async function processOneBroadcast(broadcast: FirestoreWhatsAppBroadcastDoc): Promise<void> {
  const nowIso = new Date().toISOString();
  if (broadcast.nextSendEligibleAt && broadcast.nextSendEligibleAt > nowIso) return;

  const recipient = await findNextPendingRecipient(broadcast.id);
  if (!recipient) {
    await setBroadcastStatus(broadcast.id, 'completed');
    // Não apaga na hora: o ComunicaChat/WhatsApp pode baixar a mídia alguns segundos
    // depois do HTTP 200. Mantém a pasta por algumas horas.
    scheduleBroadcastMediaCleanup(broadcast.id);
    return;
  }

  const result = await dispatchBroadcastMessage(broadcast.tenantId, broadcast.messageBlocks, recipient);
  if (result.ok) {
    await markRecipientSent(recipient.id);
    await incrementBroadcastCounters(broadcast.id, 'sentCount');
  } else {
    await markRecipientFailed(recipient.id, result.message);
    await incrementBroadcastCounters(broadcast.id, 'failedCount');
    console.error(`[whatsapp-broadcasts] falha ao enviar (broadcast=${broadcast.id}):`, result.message);
  }

  const delaySec = randomDelaySeconds(broadcast.delayMinSec, broadcast.delayMaxSec);
  await setBroadcastNextEligible(broadcast.id, new Date(Date.now() + delaySec * 1000).toISOString());
}

async function tick(): Promise<void> {
  if (tickRunning) return;
  tickRunning = true;
  try {
    const sending = await listSendingBroadcasts();
    for (const broadcast of sending) {
      await processOneBroadcast(broadcast).catch((err) => {
        console.error(`[whatsapp-broadcasts] erro no tick (broadcast=${broadcast.id}):`, err);
      });
    }
  } finally {
    tickRunning = false;
  }
}

export function startBroadcastWorker(intervalMs = 15_000): void {
  setInterval(() => {
    tick().catch((err) => console.error('[whatsapp-broadcasts] erro no worker:', err));
  }, intervalMs);
}
