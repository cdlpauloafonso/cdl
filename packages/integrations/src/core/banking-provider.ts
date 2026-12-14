import type { IntegrationContext } from './types.js';
import type { IntegrationProvider } from './integration-provider.js';

export type BankAuthMethod =
  | 'oauth2'
  | 'mtls'
  | 'certificate_a1'
  | 'api_key'
  | 'client_credentials'
  | 'unknown';

export interface BankCapabilities {
  pix: boolean;
  boleto: boolean;
  statement: boolean;
  webhook: boolean;
  cnab: boolean;
  ofx: boolean;
}

/**
 * Integração com instituição financeira — API oficial ou arquivo.
 * Nunca expor no frontend. Nunca operar via MCP em produção.
 */
export interface BankingProvider extends IntegrationProvider {
  readonly bankCode: string;
  readonly authMethod: BankAuthMethod;
  readonly capabilities: BankCapabilities;

  /** Status da conexão (sandbox/homologação/produção) */
  connectionStatus(ctx: IntegrationContext): Promise<{
    connected: boolean;
    environment: string;
    message?: string;
  }>;
}

export type BankingProviderStatus =
  | 'research'
  | 'sandbox'
  | 'homologation'
  | 'production'
  | 'not_applicable';

export interface BankingProviderCatalogEntry {
  id: string;
  displayName: string;
  status: BankingProviderStatus;
  authMethod: BankAuthMethod;
  capabilities: BankCapabilities;
  docsUrl?: string;
  notes?: string;
}
