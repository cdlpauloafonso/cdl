import type { ReconciliationSource } from './types.js';
import { importReconciliationFile } from './reconciliation-service.js';
import { suggestMatchesForReconciliation } from './match-engine.js';
import { listLinesForReconciliation } from './reconciliation-repository.js';

/**
 * Implementação local do ReconciliationProvider (Fase E).
 * Import OFX/CSV + sugestão automática de matches.
 */
export const reconciliationProvider = {
  id: 'reconciliation-manual' as const,

  async importFile(
    ctx: { tenantId: string; userId: string },
    input: {
      source: ReconciliationSource;
      fileName: string;
      content: Uint8Array | string;
      bankCode?: string;
      financeAccountId: string;
    },
  ) {
    const text =
      typeof input.content === 'string'
        ? input.content
        : new TextDecoder('utf-8').decode(input.content);

    const result = await importReconciliationFile({
      tenantId: ctx.tenantId,
      source: input.source,
      fileName: input.fileName,
      content: text,
      bankCode: input.bankCode,
      financeAccountId: input.financeAccountId,
      importedBy: ctx.userId,
    });

    return {
      id: result.batch.id,
      tenantId: ctx.tenantId,
      source: input.source,
      bankCode: input.bankCode,
      fileName: input.fileName,
      importedAt: result.batch.importedAt,
      lines: result.lines.map((l) => ({
        id: l.id,
        date: l.transactionDate,
        amount: l.amountCents,
        description: l.description,
        externalReference: l.externalReference,
      })),
      matches: result.matches.map((m) => ({
        lineId: m.lineId,
        invoiceId: m.membershipInvoiceId,
        chargeId: m.paymentChargeId,
        confidence: m.confidence,
        matchedBy: m.matchedBy,
        matchedAt: m.created_at ? String(m.created_at) : new Date().toISOString(),
      })),
    };
  },

  async suggestMatches(ctx: { tenantId: string }, batch: { id: string }) {
    const lines = await listLinesForReconciliation(ctx.tenantId, batch.id);
    const unmatched = lines.filter((l) => !l.matched);
    const suggestions = await suggestMatchesForReconciliation(ctx.tenantId, batch.id, unmatched);
    return suggestions.map((s) => ({
      lineId: s.lineId,
      invoiceId: s.membershipInvoiceId,
      chargeId: s.paymentChargeId,
      confidence: s.confidence,
      matchedBy: s.matchedBy,
      matchedAt: new Date().toISOString(),
    }));
  },
};
