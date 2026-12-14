/** Inadimplência e régua de cobrança — tipos conceituais (Etapa 8). */

import type { TenantScoped } from '../associates/types';

export type CollectionChannel = 'email' | 'whatsapp' | 'portal' | 'internal';

export type CollectionMilestoneCode =
  | 'reminder_pre_due_7'
  | 'reminder_pre_due_3'
  | 'due_today'
  | 'overdue_soft_3'
  | 'overdue_7'
  | 'overdue_15'
  | 'overdue_30';

export interface CollectionMilestone {
  code: CollectionMilestoneCode;
  daysOffset: number;
  channels: CollectionChannel[];
  templateKey: string;
  active: boolean;
}

export interface CollectionRule extends TenantScoped {
  id: string;
  name: string;
  milestones: CollectionMilestone[];
  maxMessagesPerDay?: number;
}

export type CollectionTimelineStatus = 'scheduled' | 'sent' | 'failed' | 'skipped' | 'cancelled';

export interface CollectionTimeline extends TenantScoped {
  id: string;
  membershipInvoiceId: string;
  associateId: string;
  milestoneCode: CollectionMilestoneCode;
  channel: CollectionChannel;
  scheduledFor: string;
  status: CollectionTimelineStatus;
  sentAt?: string;
  skipReason?: string;
  messageProviderRef?: string;
}

export interface PaymentReminder extends TenantScoped {
  id: string;
  membershipInvoiceId: string;
  channel: CollectionChannel;
  scheduledFor: string;
  sentAt?: string;
}

export type RenegotiationStatus = 'proposed' | 'accepted' | 'rejected' | 'expired';

export interface Renegotiation extends TenantScoped {
  id: string;
  associateId: string;
  invoiceIds: string[];
  newDueDate: string;
  discountCents?: number;
  installments?: number;
  status: RenegotiationStatus;
  proposedBy: string;
  approvedBy?: string;
  notes?: string;
}
