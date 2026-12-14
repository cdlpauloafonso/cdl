import type { IntegrationContext } from './types.js';
import type { IntegrationProvider } from './integration-provider.js';

export type ReconciliationSource =
  | 'api'
  | 'ofx'
  | 'csv'
  | 'cnab240'
  | 'cnab400'
  | 'manual';

export type MatchConfidence = 'high' | 'medium' | 'low' | 'manual';

export interface ReconciliationLine {
  id: string;
  date: string;
  amount: number;
  description: string;
  externalReference?: string;
  raw?: Record<string, unknown>;
}

export interface ReconciliationMatch {
  lineId: string;
  invoiceId?: string;
  chargeId?: string;
  confidence: MatchConfidence;
  matchedBy: 'auto' | 'user';
  matchedAt: string;
  reason?: string;
}

export interface ReconciliationBatch {
  id: string;
  tenantId: string;
  source: ReconciliationSource;
  bankCode?: string;
  fileName?: string;
  importedAt: string;
  lines: ReconciliationLine[];
  matches: ReconciliationMatch[];
}

/**
 * Conciliação bancária — extrato, retorno CNAB, OFX/CSV.
 */
export interface ReconciliationProvider extends IntegrationProvider {
  importFile(
    ctx: IntegrationContext,
    input: {
      source: ReconciliationSource;
      fileName: string;
      content: Uint8Array;
      bankCode?: string;
    }
  ): Promise<ReconciliationBatch>;

  suggestMatches(
    ctx: IntegrationContext,
    batch: ReconciliationBatch
  ): Promise<ReconciliationMatch[]>;
}
