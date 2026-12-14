/** Tenant padrão (CDL Paulo Afonso). Sobrescrever com NEXT_PUBLIC_TENANT_ID no build. */
export const DEFAULT_TENANT_ID =
  process.env.NEXT_PUBLIC_TENANT_ID?.trim() || 'cdl-paulo-afonso';

export function getTenantId(): string {
  return DEFAULT_TENANT_ID;
}
