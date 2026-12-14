# @cdl/integrations

Módulo **Integrações e Interações** — Etapa 7.

## Estrutura

```
src/
  core/
    integration-provider.ts    IntegrationProvider
    webhook-handler.ts         WebhookHandler
    message-provider.ts        MessageProvider
    banking-provider.ts        BankingProvider
    reconciliation-provider.ts ReconciliationProvider
    integration-event.ts
    integration-log.ts
    idempotency.ts
    retry-policy.ts
    types.ts
  providers/
    asaas/ resend/ whatsapp/
    sicoob/ sicredi/ banco-do-brasil/ caixa/ inter/
    open-finance/ cnab/ ofx/ csv/
  mcp/                         apoio IA (planejado)
```

## Uso (futuro)

```typescript
import type { WebhookHandler, IntegrationContext } from '@cdl/integrations/core';
```

Hoje o backend legado **não importa** este pacote — migração gradual.

## Documentação

- [integrations-interactions-module.md](../../docs/architecture/integrations-interactions-module.md)
- [webhooks.md](../../docs/integrations/webhooks.md)
- [banking-strategy.md](../../docs/integrations/banking-strategy.md)

## Typecheck

```bash
npx tsc --noEmit -p packages/integrations/tsconfig.json
```
