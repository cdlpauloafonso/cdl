# Webhooks — padrões e inventário

Especificação de webhooks recebidos e enviados pela plataforma.

---

## 1. Princípios

1. **Validar sempre** — token, HMAC ou mTLS; em produção **rejeitar** se segredo não configurado.
2. **Idempotente** — mesma entrega não processa duas vezes.
3. **Responder rápido** — 200 após enfileirar ou processar; trabalho pesado no worker.
4. **Log sanitizado** — sem corpo completo com PII em log.
5. **tenantId** — evento associado ao tenant correto.

---

## 2. Fluxo genérico

Ver diagrama em [integrations-interactions-module.md](../architecture/integrations-interactions-module.md).

### Chave de idempotência

```
{tenantId}:{providerId}:{externalEventId}
```

Fallback: hash estável do payload + event type.

### Retries (provedor externo)

Se processamento falhar após 200:

- registrar `IntegrationEvent` status `failed`
- worker retenta com `RetryPolicy` (ver `retry-policy.ts`)
- alerta após `maxAttempts`

---

## 3. Webhooks recebidos (inbound)

### Asaas — 🟢 implementado (legado)

| Item | Valor |
|------|-------|
| Rota | `POST /api/asaas/webhook` |
| Validação | Header `asaas-access-token` ou `x-asaas-access-token` |
| **Pendência** | Token opcional se `webhookToken` vazio — corrigir |
| Handler legado | `handleAsaasWebhookPayload` em `lib/asaas/` |
| Efeito | Atualiza `paymentStatus` inscrição Firestore |

Eventos típicos:

- `PAYMENT_CONFIRMED` / pagamento recebido
- `PAYMENT_OVERDUE` / vencido
- `PAYMENT_DELETED` / cancelado

### Resend — ⚪ planejado

| Item | Valor |
|------|-------|
| Rota alvo | `POST /api/integrations/resend/webhook` |
| Validação | Assinatura Svix (padrão Resend) |
| Efeito | Atualizar status entrega e-mail (bounce, delivered) |

### Bancos — ⚪ planejado

- Retorno CNAB processado internamente (não HTTP) ou callback API
- Pix webhook por banco (Inter, BB, etc.) — conforme homologação

### WhatsApp Business — ⚪ planejado

- Status mensagem (sent, delivered, read, failed)

---

## 4. Webhooks enviados (outbound) — futuro

Tenants podem registrar URL para eventos da plataforma:

| Evento | Payload resumo |
|--------|----------------|
| `inscription.created` | id, campaignId, status |
| `payment.confirmed` | inscriptionId, amount |
| `associate.created` | id (sem PII sensível) |

Assinatura: HMAC-SHA256 com secret do tenant.

---

## 5. Respostas HTTP

| Código | Quando |
|--------|--------|
| 200 | Processado ou enfileirado |
| 401 | Assinatura/token inválido |
| 404 | Tenant/rota desconhecida |
| 409 | Idempotency duplicate (opcional — ou 200 skipped) |
| 500 | Erro interno — **evitar** em webhook inbound; preferir 200 + retry interno |

**Legado Asaas:** retorna 200 mesmo em catch — revisar para log + retry sem mascarar falha silenciosa.

---

## 6. Armazenamento

Tabela/coleção alvo: `integration_events` / `webhook_deliveries`

| Campo | Descrição |
|-------|-----------|
| tenantId | |
| providerId | |
| externalEventId | |
| idempotencyKey | unique |
| status | received → processed / failed |
| payloadRef | S3/MinIO ou hash — não PII em claro no Postgres |

---

## 7. Testes

- Sandbox Asaas: disparar pagamento teste
- CLI curl com token correto/incorreto
- Duplo POST com mesmo `id` → uma baixa só
- Etapa 13: testes automatizados

---

## 8. Checklist produção

- [ ] `ASAAS_WEBHOOK_TOKEN` obrigatório
- [ ] URL pública HTTPS no painel Asaas
- [ ] Idempotency store ativo (Redis)
- [ ] Logs sem token
- [ ] Monitoramento falhas 24h

---

## 9. Referências

- `packages/integrations/src/core/webhook-handler.ts`
- `backend/src/routes/asaas.ts`
- [banking-strategy.md](./banking-strategy.md)
