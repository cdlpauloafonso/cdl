/** Mensalidades e cobranças — tipos conceituais (Etapa 8). */

import type { TenantScoped } from '../associates/types';

export type MembershipInvoiceStatus =
  | 'draft'
  | 'open'
  | 'paid'
  | 'overdue'
  | 'cancelled'
  | 'written_off';

export type PaymentChargeStatus =
  | 'pending'
  | 'confirmed'
  | 'overdue'
  | 'cancelled'
  | 'refunded';

export type PaymentMethod = 'boleto' | 'pix' | 'credit_card' | 'transfer' | 'other';

export interface MembershipInvoice extends TenantScoped {
  id: string;
  membershipId: string;
  associateId: string;
  /** Competência YYYY-MM. */
  billingPeriod: string;
  amountCents: number;
  dueDate: string;
  status: MembershipInvoiceStatus;
  paidAt?: string | null;
  description?: string;
}

export interface PaymentCharge extends TenantScoped {
  id: string;
  membershipInvoiceId: string;
  associateId: string;
  amountCents: number;
  method: PaymentMethod;
  status: PaymentChargeStatus;
  externalId?: string;
  externalCustomerId?: string;
  paymentUrl?: string;
  barcode?: string;
  pixCopyPaste?: string;
  dueDate: string;
  confirmedAt?: string | null;
}

export interface PaymentAttempt extends TenantScoped {
  id: string;
  paymentChargeId: string;
  status: PaymentChargeStatus;
  externalEventId?: string;
  rawPayloadRef?: string;
  errorMessage?: string;
}

export type PaymentAdjustmentType = 'discount' | 'waiver' | 'refund' | 'penalty' | 'other';

export interface PaymentAdjustment extends TenantScoped {
  id: string;
  membershipInvoiceId: string;
  type: PaymentAdjustmentType;
  amountCents: number;
  reason: string;
  approvedBy: string;
}

export interface GenerateInvoicesInput {
  tenantId: string;
  billingPeriod: string;
  /** Se omitido, processa todas memberships active do tenant. */
  membershipIds?: string[];
}

export interface MarkInvoicePaidInput {
  tenantId: string;
  invoiceId: string;
  paidAt: string;
  source: 'webhook' | 'manual' | 'reconciliation';
  userId?: string;
  reason?: string;
  externalPaymentId?: string;
}
