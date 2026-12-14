/**
 * Registros de billing — Postgres via Prisma (Etapa 8, migrado do Firestore).
 * Datas são expostas como string YYYY-MM-DD (não `Date`) para manter compatibilidade
 * com os consumidores existentes (admin-billing, régua de cobrança, conciliação, frontend).
 */

export type {
  MembershipStatus,
  MembershipInvoiceStatus,
  PaymentChargeStatus,
  PaymentMethod,
  PaymentAdjustmentType,
  PaymentProvider,
} from '@prisma/client';

import type {
  MembershipStatus,
  MembershipInvoiceStatus,
  PaymentChargeStatus,
  PaymentMethod,
  PaymentProvider,
} from '@prisma/client';

export interface MembershipRecord {
  id: string;
  tenantId: string;
  associateId: string;
  planId: string;
  planName?: string | null;
  status: MembershipStatus;
  startedAt: string;
  endedAt?: string | null;
  nextBillingPeriod?: string | null;
  amountCents?: number | null;
  createdBy?: string | null;
  updatedBy?: string | null;
}

export interface MembershipInvoiceRecord {
  id: string;
  tenantId: string;
  membershipId: string;
  associateId: string;
  associateName?: string | null;
  billingPeriod: string;
  amountCents: number;
  dueDate: string;
  status: MembershipInvoiceStatus;
  paidAt?: string | null;
  description?: string | null;
}

export interface PaymentChargeRecord {
  id: string;
  tenantId: string;
  membershipInvoiceId: string;
  associateId: string;
  amountCents: number;
  provider: PaymentProvider;
  method: PaymentMethod;
  status: PaymentChargeStatus;
  externalId?: string | null;
  externalCustomerId?: string | null;
  paymentUrl?: string | null;
  barcode?: string | null;
  pixCopyPaste?: string | null;
  dueDate: string;
  idempotencyKey?: string | null;
  confirmedAt?: string | null;
  lastWebhookEventId?: string | null;
}

export interface AuditLogRecord {
  id: string;
  tenantId: string;
  action: string;
  entityType: string;
  entityId: string;
  userId: string;
  userEmail?: string | null;
  metadata?: Record<string, unknown>;
}
