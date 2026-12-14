# Conciliação bancária

Baixa e conferência de pagamentos a partir de extrato, CNAB, OFX/CSV e APIs bancárias.

**Status:** código local (ex-Etapa 8 Fase E) · **domicílio alvo: [Módulo Financeiro](./finance.md) (Etapa 15)**.

Implementação via `ReconciliationProvider` ([integrations](../architecture/integrations-interactions-module.md)).

---

## 1. Objetivo

Conferir pagamentos recebidos com faturas abertas, com **confiança do match** auditável — complementando webhooks Asaas e baixa manual.

---

## 2. Fontes de dados

| Fonte | Provider | Uso típico |
|-------|----------|------------|
| Webhook Asaas | integrations/asaas | Tempo real — primário |
| OFX | `ofx` | Extrato importado |
| CSV | `csv` | Planilha banco |
| CNAB 240/400 | `cnab` | Retorno boleto |
| API banco | BankingProvider | Pix, extrato |

Ver [../integrations/banking-strategy.md](../integrations/banking-strategy.md).

---

## 3. Entidades

| Entidade | Descrição |
|----------|-----------|
| **BankReconciliation** | Sessão de importação (batch) |
| **ReconciliationLine** | Linha do extrato |
| **ReconciliationMatch** | Vínculo linha ↔ invoice |
| **ReconciliationAdjustment** | Match manual com motivo |

Alinhado a `packages/integrations/src/core/reconciliation-provider.ts`.

Extensão billing:

| Campo em match | Descrição |
|----------------|-----------|
| membershipInvoiceId | |
| paymentChargeId | se já existir |
| confidence | `high` \| `medium` \| `low` \| `manual` |
| matchedBy | `auto` \| `user` |
| bankReference | nosso número, e2e Pix |

---

## 4. Algoritmo de match (sugestão)

Prioridade decrescente:

1. **ID gateway** na linha (e2e Pix, externalReference) = `PaymentCharge.externalId` → `high`
2. **Valor exato** + **data** ± 2 dias + **CNPJ** últimos 4 dígitos na descrição → `medium`
3. **Valor exato** + data ± 5 dias, única fatura aberta do valor → `low`
4. Demais → fila revisão manual

Nunca baixar automaticamente com confidence `low` sem config tenant explícita.

---

## 5. Fluxo admin

```
1. Financeiro importa OFX/CSV ou sync API
2. Sistema cria BankReconciliation + lines
3. suggestMatches() preenche sugestões
4. Usuário confirma/rejeita (permission: billing.reconciliation.operate)
5. Para cada match confirmado:
   - MembershipInvoice → paid
   - PaymentCharge → confirmed
   - AuditLog + IntegrationLog
```

---

## 6. Relação com inadimplência

- Se match tardio: cancelar lembretes pendentes na `CollectionTimeline`
- Se valor parcial: `PaymentAdjustment` + saldo remanescente `open`

---

## 7. Priorização produto

| Fase | Entrega |
|------|---------|
| 1 | Conciliação manual CSV/OFX + UI match |
| 2 | Webhook Asaas como primário (já parcial) |
| 3 | CNAB retorno cooperativas |
| 4 | API banco sandbox |

---

## 8. Auditoria

Cada baixa via conciliação registra:

- `source`: ofx \| csv \| cnab \| api
- `bankCode`, `fileName` ou `apiRequestId`
- `confidence`, `matchedBy`, `userId`
- timestamp

---

## 9. Referências

- [finance.md](./finance.md) — módulo Financeiro (Etapa 15)
- [../implementation/15-modulo-financeiro.md](../implementation/15-modulo-financeiro.md)
- [../integrations/banking-strategy.md](../integrations/banking-strategy.md)
- `packages/integrations/src/core/reconciliation-provider.ts`
