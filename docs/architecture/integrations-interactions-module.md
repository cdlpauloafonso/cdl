# Módulo Integrações e Interações

Concentra **integrações técnicas** e **interações com usuários** em um único domínio — separado de CMS, eventos e billing.

**Versão:** 1.0 (Etapa 7)  
**Código legado:** ainda em `backend/src/routes/asaas.ts`, `resend-integration.ts`, `lib/asaas/`, `lib/certificate-email/`

---

## 1. Propósito

| Subdomínio | O que faz |
|------------|-----------|
| **APIs externas** | Asaas, Resend, bancos, WhatsApp, Open Finance |
| **Webhooks** | Pagamento confirmado, mensagem entregue, retorno bancário |
| **Arquivos** | CNAB, OFX, CSV, extratos importados |
| **Interações** | E-mail, WhatsApp, SMS, notificações no portal |
| **MCP (apoio)** | Docs, sandbox, logs sanitizados para IA |

**Não faz:** regra de negócio de associados, limites de inscrição, geração de PDF de certificado (consome providers daqui).

---

## 2. Arquitetura em camadas

```
┌─────────────────────────────────────────────────────────┐
│  apps/web, apps/api (rotas HTTP)                        │
│  /api/asaas/*  /api/resend/*  /api/integrations/*       │
└───────────────────────────┬─────────────────────────────┘
                            │
┌───────────────────────────v─────────────────────────────┐
│  backend/src/modules/integrations-interactions/         │
│  services · repositories · schemas · routes             │
└───────────────────────────┬─────────────────────────────┘
                            │
┌───────────────────────────v─────────────────────────────┐
│  packages/integrations/                                 │
│  core/ · providers/ · mcp/                              │
└───────────────────────────┬─────────────────────────────┘
                            │
         ┌──────────────────┼──────────────────┐
         v                  v                  v
    Asaas API          Resend API         Bancos / CNAB
```

---

## 3. Pacote `@cdl/integrations`

Local: `packages/integrations/src/`

### Core (interfaces)

| Arquivo | Interface |
|---------|-----------|
| `integration-provider.ts` | `IntegrationProvider` |
| `webhook-handler.ts` | `WebhookHandler` |
| `message-provider.ts` | `MessageProvider` |
| `banking-provider.ts` | `BankingProvider` |
| `reconciliation-provider.ts` | `ReconciliationProvider` |
| `integration-event.ts` | `IntegrationEvent` |
| `integration-log.ts` | `IntegrationLogWriter` |
| `idempotency.ts` | `IdempotencyStore` |
| `retry-policy.ts` | `RetryPolicy` |

Toda operação recebe `IntegrationContext` com **`tenantId`**.

### Providers (pastas)

```
providers/
  asaas/          🟢 legado em backend
  resend/         🟢 legado em backend
  whatsapp/       ⚪
  sicoob/         ⚪ pesquisa
  sicredi/        ⚪ pesquisa
  banco-do-brasil/⚪ pesquisa
  caixa/          ⚪ pesquisa
  inter/          ⚪ pesquisa
  open-finance/   ⚪ pesquisa
  cnab/ ofx/ csv/ ⚪ arquivos
```

---

## 4. Fluxo webhook padrão

```
1. POST /api/.../webhook
2. resolveTenant (Host ou path)
3. WebhookHandler.validateRequest()  → 401 se inválido
4. IdempotencyStore.tryAcquire(key)
5. parseEvent() → IntegrationEvent
6. IntegrationLogWriter (received)
7. handler.handle() → domínio (billing, events)
8. mark idempotency completed
9. 200 { received: true }
```

Fila/retry: `apps/worker` + Redis (Etapa 5 Docker já sobe Redis).

---

## 5. Credenciais

| Store | Uso |
|-------|-----|
| Firestore `integrations/{tenantId}_{provider}` | Preferido multi-tenant |
| `.env` | Fallback CDL single-tenant |
| Vault (futuro) | Enterprise |

Cliente Firestore: **bloqueado** (rules `allow read, write: if false`).

Admin UI: `frontend/.../admin/configuracoes/apis` — chama API com `requireAdminAuth`.

---

## 6. Interações (mensagens)

Canais alvo:

| Canal | Provider | Casos de uso |
|-------|----------|--------------|
| E-mail | Resend, SMTP | Certificados, cobrança, comunicados |
| WhatsApp | Business API | Lembrete vencimento, confirmação inscrição |
| Push/portal | interno | Notificação associado |

`MessageProvider.send()` exige:

- consentimento / base legal LGPD
- template por tenant
- sem CPF/CNPJ completo no corpo
- `AuditLog` + `IntegrationLog`

---

## 7. Separação: integração vs domínio

| Responsabilidade | Módulo |
|------------------|--------|
| Chamar API Asaas | integrations |
| Decidir se inscrição está paga | events / payments service |
| Enviar e-mail Resend | integrations |
| Montar PDF certificado | certificates (usa MessageProvider) |
| Importar OFX | integrations |
| Dar baixa em mensalidade | billing (usa ReconciliationProvider) |

---

## 8. Migração do legado

| Ordem | Ação |
|-------|------|
| 1 | Implementar `AsaasWebhookHandler` em `packages/integrations` espelhando lógica atual |
| 2 | `integrations-interactions` service chama handler |
| 3 | Rotas `asaas.ts` delegam ao service (thin routes) |
| 4 | Repetir Resend |
| 5 | Unificar `/api/integrations/status` multi-provider |

**Sem big-bang:** rotas antigas permanecem até paridade testada.

---

## 9. Observabilidade

`IntegrationLogEntry` — campos permitidos em metadata; `sanitizeLogMetadata()` remove tokens e PII.

Métricas futuras: taxa de falha webhook, latência provider, fila pendente.

---

## 10. Multi-tenant

- Credencial por `(tenantId, providerId)`
- Webhook URL pode incluir tenant: `/api/integrations/:tenantId/asaas/webhook` ou resolver por token
- Idempotency key: `{tenantId}:{provider}:{externalEventId}`

---

## 11. Referências

- [integrations.md](./integrations.md) — mapa atual
- [../integrations/webhooks.md](../integrations/webhooks.md)
- [../integrations/banking-strategy.md](../integrations/banking-strategy.md)
- [../integrations/mcp-strategy.md](../integrations/mcp-strategy.md)
- [../ai/mcp.md](../ai/mcp.md)
