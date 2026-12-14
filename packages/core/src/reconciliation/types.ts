/** Conciliação bancária — extensão billing (Etapa 8). */

import type { TenantScoped } from '../associates/types';

export type ReconciliationSource = 'ofx' | 'csv' | 'cnab' | 'api' | 'manual';

export type MatchConfidence = 'high' | 'medium' | 'low' | 'manual';

export type ReconciliationBatchStatus =
  | 'imported'
  | 'matching'
  | 'review'
  | 'completed'
  | 'failed';

export interface BankReconciliation extends TenantScoped {
  id: string;
  source: ReconciliationSource;
  bankCode?: string;
  fileName?: string;
  apiRequestId?: string;
  status: ReconciliationBatchStatus;
  lineCount: number;
  matchedCount: number;
  importedBy: string;
}

export interface ReconciliationLine extends TenantScoped {
  id: string;
  reconciliationId: string;
  transactionDate: string;
  amountCents: number;
  description: string;
  bankReference?: string;
  documentNumber?: string;
}

export interface ReconciliationMatch extends TenantScoped {
  id: string;
  reconciliationId: string;
  lineId: string;
  membershipInvoiceId: string;
  paymentChargeId?: string;
  confidence: MatchConfidence;
  matchedBy: 'auto' | 'user';
  confirmedBy?: string;
  confirmedAt?: string;
}

export interface ReconciliationAdjustment extends TenantScoped {
  id: string;
  matchId: string;
  reason: string;
  userId: string;
}

export interface SuggestMatchesInput {
  tenantId: string;
  reconciliationId: string;
}

export interface ConfirmMatchInput {
  tenantId: string;
  matchId: string;
  userId: string;
  reason?: string;
}
