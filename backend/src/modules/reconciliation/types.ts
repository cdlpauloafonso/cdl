export type ReconciliationSource = 'ofx' | 'csv' | 'cnab' | 'api' | 'manual';

export type MatchConfidence = 'high' | 'medium' | 'low' | 'manual';

export type ReconciliationBatchStatus =
  | 'imported'
  | 'matching'
  | 'review'
  | 'completed'
  | 'failed';

export type ReconciliationMatchStatus = 'suggested' | 'confirmed' | 'rejected';

export type StatementDirection = 'credit' | 'debit';

export type ParsedStatementLine = {
  transactionDate: string;
  amountCents: number;
  description: string;
  bankReference?: string;
  externalReference?: string;
  direction: StatementDirection;
};

export type FirestoreBankReconciliationDoc = {
  id: string;
  tenantId: string;
  source: ReconciliationSource;
  bankCode?: string;
  financeAccountId?: string;
  financeAccountName?: string;
  fileName?: string;
  status: ReconciliationBatchStatus;
  lineCount: number;
  matchedCount: number;
  confirmedCount: number;
  importedBy: string;
  importedAt: string;
  created_at?: unknown;
  updated_at?: unknown;
};

export type FirestoreReconciliationLineDoc = {
  id: string;
  tenantId: string;
  reconciliationId: string;
  transactionDate: string;
  amountCents: number;
  description: string;
  bankReference?: string;
  externalReference?: string;
  direction: 'credit' | 'debit';
  matched: boolean;
  created_at?: unknown;
};

export type FirestoreReconciliationMatchDoc = {
  id: string;
  tenantId: string;
  reconciliationId: string;
  lineId: string;
  membershipInvoiceId?: string;
  membershipInvoiceIds?: string[];
  paymentChargeId?: string;
  cashEntryId?: string;
  cashEntryCreated?: boolean;
  financeTransactionId?: string;
  differenceReason?: string;
  settledInvoiceIds?: string[];
  confidence: MatchConfidence;
  matchedBy: 'auto' | 'user';
  status: ReconciliationMatchStatus;
  confirmedBy?: string;
  confirmedAt?: string;
  reason?: string;
  created_at?: unknown;
  updated_at?: unknown;
};
