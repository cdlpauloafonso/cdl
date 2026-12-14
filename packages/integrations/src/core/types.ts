/**
 * Contexto compartilhado para providers e webhooks.
 * tenantId obrigatório em operações multi-tenant.
 */

export type IntegrationEnvironment = 'sandbox' | 'production';

export type IntegrationProviderId =
  | 'asaas'
  | 'resend'
  | 'smtp'
  | 'whatsapp'
  | 'sicoob'
  | 'sicredi'
  | 'banco-do-brasil'
  | 'caixa'
  | 'inter'
  | 'open-finance'
  | 'cnab'
  | 'ofx'
  | 'csv';

export type IntegrationStatus = 'disabled' | 'configured' | 'ready' | 'error';

export interface IntegrationContext {
  tenantId: string;
  environment: IntegrationEnvironment;
  /** ID do usuário ou sistema que disparou a ação */
  actorId?: string;
  correlationId?: string;
}

export interface HealthCheckResult {
  ok: boolean;
  status: IntegrationStatus;
  message?: string;
  checkedAt: string;
}

export interface IntegrationCredentialsRef {
  /** Onde as credenciais estão armazenadas — nunca o valor */
  store: 'firestore' | 'env' | 'vault';
  documentPath?: string;
  envKeys?: string[];
}
