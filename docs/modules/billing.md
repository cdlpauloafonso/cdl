# Módulo Billing — Mensalidades e cobranças

Financeiro recorrente de associados: planos, faturas, cobranças, boletos/Pix e integração com gateways.

**Status:** Fase B implementada localmente (mensalidade manual). Gateway Asaas e produção — Fase C / deploy pendente.

---

## 1. Objetivo

Automatizar mensalidades com rastreabilidade ponta a ponta — da geração da fatura à baixa (webhook ou manual). **Conciliação bancária** é responsabilidade do [Módulo Financeiro](./finance.md) (Etapa 15), que referencia faturas de mensalidade.

---

## 2. Escopo funcional alvo

- Planos com valor, periodicidade (mensal, anual), reajuste
- Geração recorrente de **MembershipInvoice**
- Cobrança via **Asaas** (fase 1) e banco direto (fase 2)
- Baixa automática (webhook) e manual (auditoria)
- Histórico por associado
- Inadimplência e acordos (ver [collections.md](./collections.md))

---

## 3. Entidades

| Entidade | Descrição |
|----------|-----------|
| **AssociatePlan** | Catálogo (preço, periodicidade, benefícios) |
| **Membership** | Associado + plano + data início/fim |
| **MembershipInvoice** | Fatura de um período (competência) |
| **PaymentCharge** | Cobrança enviada ao gateway (boleto/Pix/cartão) |
| **PaymentAttempt** | Tentativa de pagamento / retorno gateway |
| **PaymentAdjustment** | Desconto, isenção, estorno manual |

Tipos: `packages/core/src/billing/types.ts`

---

## 4. Ciclo de vida da fatura

```
Membership (active)
       │
       v  [job mensal / apps/worker]
MembershipInvoice (open)
       │
       v  [create charge via Asaas]
PaymentCharge (pending)
       │
       ├── webhook PAYMENT_CONFIRMED ──► paid
       ├── manual mark paid (finance_manager) ──► paid + AuditLog
       └── vencimento ──► overdue ──► collections
```

### Status `MembershipInvoice`

| Status | Significado |
|--------|-------------|
| `draft` | Gerada, não emitida |
| `open` | Aguardando pagamento |
| `paid` | Quitada |
| `overdue` | Vencida |
| `cancelled` | Cancelada |
| `written_off` | Perda / acordo especial |

### Status `PaymentCharge`

`pending` | `confirmed` | `overdue` | `cancelled` | `refunded`

---

## 5. Integração Asaas (fase 1)

Reutilizar `@cdl/integrations` provider Asaas:

- Customer = Associate (CNPJ/CPF conforme tipo)
- Subscription ou payment avulso por competência
- Webhook atual de inscrição **estendido** ou handler separado `billing.payment.confirmed`

**Separar domínios:**

- `inscription.payment` (eventos) — já existe
- `membership.invoice.payment` (associados) — novo handler

Idempotency key: `{tenantId}:billing:{invoiceId}:{externalPaymentId}`

---

## 6. Regras obrigatórias

1. **Baixa automática** só via webhook validado ou conciliação com confiança `high`.
2. **Baixa manual** exige `userId`, `reason`, `AuditLog`.
3. Valores em **centavos** (integer) internamente; exibição em reais.
4. Não expor link de boleto com PII na URL.
5. Reajuste de plano: aplica na próxima competência ou pro-rata (config tenant).
6. Toda fatura ligada a `tenantId` + `membershipId`.

---

## 7. Jobs (apps/worker)

| Job | Cron | Ação | Hoje |
|-----|------|------|------|
| `generate-monthly-invoices` | dia 1, 06:00 | Cria invoices `open` | CLI + `POST /api/admin/billing/jobs/generate-invoices` |
| `sync-charge-status` | horário | Poll gateway se webhook falhou | Fase C |
| `mark-overdue` | diário | `open` → `overdue` após dueDate | Incluído no job generate (Fase B) |

---

## 8. Admin UI

| Rota | Status |
|------|--------|
| `/admin/associados/financeiro?id=...` | ✅ Fase B |
| `/admin/billing/invoices` | ✅ Fase B |
| Emitir cobrança Asaas | Fase C |
| Export CSV | Pendente |
| Cancelar / renegociar | Fase D+ |

---

## 9. Portal do associado (futuro)

- Ver faturas em aberto e pagas
- Segunda via boleto/Pix (token seguro, expiração)
- **Sem** exibir dados de outros associados

---

## 10. Estado de implementação (2026-07-04)

| Fase | Status |
|------|--------|
| A — Fundação `tenantId`, planos em centavos | ✅ código |
| B — Membership, faturas manuais, `auditLogs` | ✅ código |
| C — Asaas / `PaymentCharge` | ✅ código · ⚠️ deploy |
| D — Inadimplência | ✅ código |
| F — Portal associado | ⚪ |
| Conciliação | → [finance.md](./finance.md) Etapa 15 |

API: `backend/src/routes/admin-billing.ts` · UI: `/admin/billing/invoices`

Ver checklist completo: `docs/implementation/08-associados-mensalidades.md` e `docs/implementation/roadmap.md`.

---

## 11. Relação com legado `planos`

| Legado `Plano` | Alvo |
|----------------|------|
| `preco: string` | `amountCents: number` |
| `periodicidade: string` | enum `monthly` \| `yearly` |
| `beneficios: string[]` | mantido |
| Sem vínculo associado | `Membership` |

Migração: script que cria `AssociatePlan` a partir de `planos` + parse de `preco`.

---

## 12. MVP checklist

Ver [../implementation/08-associados-mensalidades.md](../implementation/08-associados-mensalidades.md) e [../implementation/roadmap.md](../implementation/roadmap.md).

---

## 13. Referências

- [associates.md](./associates.md)
- [collections.md](./collections.md)
- [finance.md](./finance.md) — conciliação e tesouraria
- [bank-reconciliation.md](./bank-reconciliation.md)
- [../integrations/webhooks.md](../integrations/webhooks.md)
