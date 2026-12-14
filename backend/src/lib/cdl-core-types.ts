/**
 * Ponte de tipos para @cdl/core (compile-time only).
 * Path alias em tsconfig.json — não gera import em runtime.
 */
import type { Associate, AssociatePlan, MembershipInvoiceStatus } from '@cdl/core';

export type { Associate, AssociatePlan, MembershipInvoiceStatus };

/** Garante que o alias @cdl/core resolve no typecheck do backend. */
export type CdlCoreTypesLoaded = Associate['id'];
