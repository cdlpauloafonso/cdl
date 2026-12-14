/** Tipos Firestore — régua de cobrança (Fase D). */

export type CollectionChannel = 'email' | 'whatsapp' | 'portal' | 'internal';

export type CollectionMilestoneCode =
  | 'reminder_pre_due_7'
  | 'reminder_pre_due_3'
  | 'due_today'
  | 'overdue_soft_3'
  | 'overdue_7'
  | 'overdue_15'
  | 'overdue_30';

export type CollectionTimelineStatus = 'scheduled' | 'sent' | 'failed' | 'skipped' | 'cancelled';

export interface CollectionMilestone {
  code: CollectionMilestoneCode;
  daysOffset: number;
  channels: CollectionChannel[];
  templateKey: string;
  active: boolean;
}

export interface FirestoreCollectionRuleDoc {
  tenantId: string;
  name: string;
  milestones: CollectionMilestone[];
  maxMessagesPerDay?: number;
  enabled: boolean;
  updated_at?: unknown;
}

export interface FirestoreCollectionTimelineDoc {
  id: string;
  tenantId: string;
  membershipInvoiceId: string;
  associateId: string;
  milestoneCode: CollectionMilestoneCode;
  channel: CollectionChannel;
  scheduledFor: string;
  status: CollectionTimelineStatus;
  sentAt?: string | null;
  skipReason?: string;
  messageProviderRef?: string;
  created_at?: unknown;
}

export interface FirestorePaymentAccessTokenDoc {
  token: string;
  tenantId: string;
  membershipInvoiceId: string;
  associateId: string;
  expiresAt: string;
  created_at?: unknown;
}

export type RunCollectionsResult = {
  tenantId: string;
  runDate: string;
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
  internalAlerts: number;
  details: Array<{
    invoiceId: string;
    milestone: CollectionMilestoneCode;
    channel: CollectionChannel;
    status: CollectionTimelineStatus;
    reason?: string;
  }>;
};
