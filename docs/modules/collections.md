# Módulo Collections — Inadimplência e régua de cobrança

Régua de comunicação para mensalidades vencidas, renegociação e alertas internos.

**Status:** especificação (Etapa 8). **Não implementado.**

---

## 1. Objetivo

Recuperar receita de forma **ética e conforme LGPD**: lembretes antes e depois do vencimento, sem expor dados financeiros em links públicos.

---

## 2. Régua padrão (configurável por tenant)

| Marco | Código | Canal sugerido | Mensagem |
|-------|--------|----------------|----------|
| D-7 | `reminder_pre_due_7` | e-mail, WhatsApp | Lembrete amigável |
| D-3 | `reminder_pre_due_3` | e-mail | Vencimento próximo |
| D0 | `due_today` | e-mail, WhatsApp | Vence hoje |
| D+3 | `overdue_soft_3` | e-mail | Atraso leve |
| D+7 | `overdue_7` | e-mail, WhatsApp | Inadimplência |
| D+15 | `overdue_15` | e-mail | Proposta regularização |
| D+30 | `overdue_30` | notificação interna | Alerta equipe financeira |

`CollectionRule` por tenant pode desativar marcos ou alterar canais.

---

## 3. Entidades

| Entidade | Descrição |
|----------|-----------|
| **CollectionRule** | Config da régua (marcos, canais, templates) |
| **CollectionTimeline** | Evento agendado/enviado por invoice |
| **PaymentReminder** | Instância de lembrete |
| **Renegotiation** | Acordo (novo vencimento, desconto, parcelas) |

Tipos: `packages/core/src/collections/types.ts`

---

## 4. Fluxo

```
MembershipInvoice (overdue)
       │
       v
CollectionScheduler (worker diário)
       │
       ├── avalia dias desde dueDate
       ├── verifica CollectionRule
       ├── verifica consentimento canal
       └── enfileira MessageProvider (integrations)
                 │
                 v
       CollectionTimeline (sent | failed | skipped)
```

### Motivos de `skipped`

- Associado com `status: suspended` e política tenant
- Fatura já `paid` (race com webhook)
- Limite de mensagens/dia atingido
- Sem e-mail/telefone válido
- Opt-out de cobrança por WhatsApp

---

## 5. Templates de mensagem

- Por tenant em `TenantSetting` ou `packages/email-templates`
- Variáveis permitidas: `{{tradeName}}`, `{{dueDate}}`, `{{amount}}`, `{{paymentLink}}`
- **Proibido:** CPF/CNPJ completo, linha digitável em SMS/WhatsApp se política restringir

Link de pagamento: token assinado, expira em 72h, rota `/pagar/{token}`

---

## 6. Renegociação

| Campo | Descrição |
|-------|-----------|
| invoiceIds | faturas incluídas |
| newDueDate | |
| discountCents | opcional |
| installments | opcional |
| approvedBy | userId |
| status | `proposed` \| `accepted` \| `rejected` |

Gera `PaymentAdjustment` + nova `PaymentCharge` se necessário.

---

## 7. Canais

| Canal | Provider | Consentimento |
|-------|----------|---------------|
| E-mail | Resend / SMTP | opt-in implícito contrato |
| WhatsApp | Business API | opt-in explícito recomendado |
| Portal | notificação in-app | login associado |
| Interno | admin notification | N/A |

Via `MessageProvider` em `@cdl/integrations`.

---

## 8. Métricas

- Taxa de recuperação pós-régua
- Mensagens enviadas / falhas
- Tempo médio de regularização
- Inadimplência por plano e categoria

---

## 9. LGPD

- Base legal: execução de contrato + legítimo interesse (cobrança)
- Direito de oposição a canais específicos (preferências associado)
- Log sem conteúdo integral de mensagens com PII em claro

---

## 10. Referências

- [billing.md](./billing.md)
- [associates.md](./associates.md)
- [../architecture/integrations-interactions-module.md](../architecture/integrations-interactions-module.md)
