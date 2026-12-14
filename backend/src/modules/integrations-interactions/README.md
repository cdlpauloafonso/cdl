# Módulo Integrações e Interações (backend)

Camada HTTP que orquestra `@cdl/integrations` e persiste logs/eventos.

## Estrutura alvo

```
integrations-interactions/
  routes/        # Montagem em /api/integrations (futuro)
  services/      # Orquestração, tenantId, permissões
  repositories/  # Firestore integrations/, integration_logs
  schemas/       # Zod — validação entrada
  index.ts
```

## Estado atual (Etapa 7)

- **Rotas legadas** permanecem em `backend/src/routes/`:
  - `asaas.ts` → `/api/asaas`
  - `resend-integration.ts` → `/api/resend`
- Este módulo é **placeholder** até migração gradual.

## Regras

1. Toda rota resolve `tenantId` (futuro).
2. Webhooks usam `WebhookHandler` + idempotência.
3. Credenciais só via Admin SDK / env servidor.
4. Nenhuma lógica bancária no frontend.

Ver `docs/architecture/integrations-interactions-module.md`.
