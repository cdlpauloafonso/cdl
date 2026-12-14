import type { Request } from 'express';

/** Alinhado a packages/core — evita import runtime de @cdl/core no dist. */
export const DEFAULT_TENANT_ID = 'cdl-paulo-afonso';

/**
 * Resolve tenant da requisição (fase 1: env ou default CDL).
 * Futuro: host header, membership, path `/api/tenants/:tenantId`.
 */
export function resolveTenantId(req?: Request): string {
  const fromHeader = req?.headers['x-tenant-id'];
  if (typeof fromHeader === 'string' && fromHeader.trim()) {
    return fromHeader.trim();
  }
  const fromEnv = process.env.DEFAULT_TENANT_ID?.trim();
  if (fromEnv) return fromEnv;
  return DEFAULT_TENANT_ID;
}
