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
2. **Valor exato** + janela de até 20 dias do vencimento (ou 5 dias da data de pagamento, se a fatura já estiver quitada) + **nome do associado** ou **CNPJ** na descrição → `medium`
3. **Valor exato** + mesma janela, única fatura candidata daquele valor → `low`
4. **Um Pix que soma várias mensalidades** do mesmo associado, quando o nome ou o CNPJ aparece na descrição e existe um único conjunto cuja soma fecha com a linha → `medium`. A baixa das faturas só acontece depois da confirmação.
5. Demais → o operador busca pelo nome, marca as faturas cuja soma fecha com o Pix, vincula um lançamento do livro-caixa ou registra um lançamento novo

A consulta do extrato Sicoob aceita mês, um dia ou um período. Período que atravessa o mês é buscado em fatias, porque a API consulta um mês por vez.

O Sicoob informa o valor sempre positivo. A importação lê o tipo do lançamento (`CREDITO` ou `DEBITO`) e grava a linha como entrada ou saída. Sugestão de fatura vale só para entrada. Saída se confere com o livro-caixa.

Uma nova busca do mesmo período Sicoob atualiza a importação existente: as linhas já conferidas permanecem e só entram os lançamentos novos. Tarifa, transferência ou estorno que não devem ir para o livro-caixa podem ser conferidos sem lançamento, com o motivo registrado.

Fatura já paga pode ser vinculada só para conferir o extrato. A baixa não é repetida.

Nunca baixar automaticamente com confidence `low` sem config tenant explícita.

---

## 5. Fluxo admin

```
1. Financeiro importa OFX/CSV ou sync API
2. Sistema cria BankReconciliation + lines
3. suggestMatches() preenche sugestões
4. Usuário confirma/rejeita (permission: billing.reconciliation.operate)
5. Para cada match confirmado:
   - Cada MembershipInvoice em aberto do vínculo → paid (fatura já paga só fica conferida). Um Pix pode quitar várias faturas do mesmo associado.
   - PaymentCharge → confirmed
   - Lançamento do livro-caixa, quando a linha não é mensalidade
   - Conferência sem lançamento, com motivo, quando a linha não deve gerar fatura nem caixa
   - Desfazer conferência: a linha volta a pendente; só reabre a fatura que esta conferência baixou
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
