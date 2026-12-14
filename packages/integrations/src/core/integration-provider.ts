import type { HealthCheckResult, IntegrationContext, IntegrationProviderId } from './types.js';

/**
 * Contrato base para qualquer integração externa (gateway, banco, mensageria).
 */
export interface IntegrationProvider {
  readonly id: IntegrationProviderId;
  readonly displayName: string;

  /** Credenciais configuradas para o tenant/ambiente */
  isConfigured(ctx: IntegrationContext): Promise<boolean>;

  healthCheck(ctx: IntegrationContext): Promise<HealthCheckResult>;
}

export type IntegrationProviderFactory = (
  ctx: IntegrationContext
) => Promise<IntegrationProvider>;
