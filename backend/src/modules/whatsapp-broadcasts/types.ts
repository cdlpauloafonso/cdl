/** Tipos Firestore — módulo de campanhas WhatsApp (disparo em massa via ComunicaChat). */

export type BroadcastStatus = 'draft' | 'sending' | 'paused' | 'completed' | 'cancelled';

export type BroadcastAudienceSource = 'associados' | 'csv';

export type BroadcastRecipientStatus = 'pending' | 'sent' | 'failed';

export type BroadcastMessageBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; caption?: string }
  | { type: 'video'; url: string; caption?: string }
  | { type: 'audio'; url: string }
  | { type: 'document'; url: string; fileName: string };

export interface FirestoreWhatsAppBroadcastDoc {
  id: string;
  tenantId: string;
  name: string;
  status: BroadcastStatus;
  messageBlocks: BroadcastMessageBlock[];
  variableTokens: string[];
  delayMinSec: number;
  delayMaxSec: number;
  audienceSource: BroadcastAudienceSource;
  audienceFilter?: { status?: string };
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  /** Definido pelo worker após cada envio: nenhuma nova mensagem sai antes deste instante. */
  nextSendEligibleAt?: string | null;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FirestoreWhatsAppBroadcastRecipientDoc {
  id: string;
  tenantId: string;
  broadcastId: string;
  contactId: string;
  displayName: string;
  variables: Record<string, string>;
  status: BroadcastRecipientStatus;
  sentAt?: string | null;
  error?: string | null;
}
