# Módulo Financeiro

Gestão financeira completa da instituição: tesouraria, contas bancárias, extrato, conciliação, contas a pagar/receber e caixa.

**Status:** 🟡 Etapa 15 em andamento. O cadastro novo, contas, pagar/receber, relatórios e vínculo da conciliação estão no código local e ainda não foram publicados. Plano: [../implementation/16-ajuste-cadastro-transacoes.md](../implementation/16-ajuste-cadastro-transacoes.md).

**Relacionamento:** o módulo **Billing** (Etapa 8) continua responsável por **mensalidades de associados** (Contas a Receber — subconjunto). O Financeiro consolida *todos* os fluxos de dinheiro.

---

## 1. Objetivo

Substituir planilhas e o **Livro Caixa** legado (Firestore client-side) por um domínio unificado, auditável e multi-tenant:

- visão de saldo por conta bancária;
- importação de extrato (OFX/CSV/API);
- conciliação com lançamentos internos;
- contas a pagar e a receber;
- integração com cobrança Asaas e mensalidades.

---

## 2. Mapa de submódulos

```
Financeiro
├── Tesouraria          → contas bancárias, saldo, movimentos importados
├── Conciliação         → match extrato ↔ lançamentos (AR, AP, caixa, billing)
├── Contas a receber    → títulos a receber (inclui mensalidades / billing)
├── Contas a pagar      → fornecedores, despesas, boletos
├── Caixa               → livro caixa (evolução do /admin/livro-caixa)
└── Relatórios          → fluxo de caixa, DRE simplificado, inadimplência
```

| Submódulo | Legado / origem | Prioridade |
|-----------|-----------------|------------|
| Conciliação | Fase E Etapa 8 (`/admin/billing/reconciliation`) | **P1** — código local existe |
| Caixa | `/admin/livro-caixa` (Firestore client) | P1 — migrar para API |
| Contas a receber (AR) | Billing Etapa 8 (`membershipInvoices`) | P1 — já parcial |
| Tesouraria | — | P2 |
| Contas a pagar (AP) | — | P2 |
| Relatórios | — | P3 |

---

## 3. Entidades (Firestore / domínio)

### 3.1 Tesouraria

| Entidade | Coleção | Descrição |
|----------|---------|-----------|
| **BankAccount** | `bankAccounts` | Conta corrente/poupança da entidade (banco, agência, número, saldo inicial) |
| **BankMovement** | `bankMovements` | Movimento importado ou manual (data, valor, descrição, conta, origem) |

### 3.2 Conciliação

| Entidade | Coleção | Descrição |
|----------|---------|-----------|
| **BankReconciliation** | `bankReconciliations` | Sessão de importação (batch OFX/CSV) |
| **ReconciliationLine** | `reconciliationLines` | Linha do extrato |
| **ReconciliationMatch** | `reconciliationMatch` | Vínculo linha ↔ título/lançamento |
| **ReconciliationAdjustment** | — | Match manual com motivo (campo em match) |

Tipos: `packages/core/src/reconciliation/types.ts` · implementação atual: `backend/src/modules/reconciliation/`

### 3.3 Contas a receber (AR)

| Entidade | Coleção | Descrição |
|----------|---------|-----------|
| **Receivable** | `receivables` | Título genérico a receber (futuro) |
| **MembershipInvoice** | `membershipInvoices` | Fatura de mensalidade (**Billing**) |
| **PaymentCharge** | `paymentCharges` | Cobrança gateway (**Billing**) |

> Mensalidades permanecem no domínio Billing; Financeiro **referencia** `membershipInvoiceId` na conciliação.

### 3.4 Contas a pagar (AP)

| Entidade | Coleção | Descrição |
|----------|---------|-----------|
| **Payable** | `payables` | Título a pagar (fornecedor, vencimento, valor) |
| **PayablePayment** | `payablePayments` | Baixa / pagamento efetuado |

### 3.5 Caixa (livro caixa)

| Entidade | Coleção | Descrição |
|----------|---------|-----------|
| **CashCategory** | `cashCategories` | Categorias receita/despesa |
| **CashEntry** | `cashEntries` | Lançamento de caixa (evolução de transações livro-caixa) |

Legado: `transacoesLivroCaixa` / categorias no Firestore — migrar com script de backfill.

O lançamento atual (`data`, descrição, categoria, entrada/saída, valor, método, confirmado/pendente) permanece só como legado. O cadastro alvo de transação está em [../implementation/16-ajuste-cadastro-transacoes.md](../implementation/16-ajuste-cadastro-transacoes.md): competência separada do pagamento, valor original separado do valor pago, pessoa, conta financeira, parcelas, anexos e auditoria.

---

## 4. Rotas API (alvo)

Prefixo: **`/api/admin/finance`**

### Tesouraria

| Método | Rota | Função |
|--------|------|--------|
| GET | `/bank-accounts` | Listar contas |
| POST | `/bank-accounts` | Criar conta |
| GET | `/bank-accounts/:id/movements` | Movimentos da conta |
| POST | `/bank-accounts/:id/import` | Importar extrato (OFX/CSV) → movimentos + batch conciliação |

### Conciliação *(primário: `/api/admin/finance/reconciliations`; alias legado em `/api/admin/billing/reconciliations`)*

| Método | Rota | Função |
|--------|------|--------|
| GET | `/reconciliations` | Listar sessões |
| POST | `/reconciliations/import` | Import OFX/CSV |
| GET | `/reconciliations/:id` | Detalhe (linhas + matches) |
| POST | `/reconciliations/:id/suggest-matches` | Recalcular sugestões |
| POST | `/reconciliations/:id/lines/:lineId/match` | Vínculo manual |
| POST | `/reconciliations/:id/matches/:matchId/confirm` | Confirmar baixa |
| POST | `/reconciliations/:id/matches/:matchId/reject` | Rejeitar sugestão |
| POST | `/reconciliations/:id/lines/:lineId/ignore` | Conferir linha sem fatura nem lançamento |
| POST | `/reconciliations/:id/lines/:lineId/undo` | Desfazer conferência da linha |

### Contas a receber

| Método | Rota | Função |
|--------|------|--------|
| GET | `/receivables` | Listar títulos AR (filtros) |
| GET | `/receivables/:id` | Detalhe |

> Mensalidades: rotas atuais em `/api/admin/billing/*` permanecem até unificação de UI.

### Contas a pagar

| Método | Rota | Função |
|--------|------|--------|
| GET/POST | `/payables` | CRUD títulos AP |
| POST | `/payables/:id/mark-paid` | Baixa com auditoria |

### Caixa

| Método | Rota | Função |
|--------|------|--------|
| GET/POST | `/cash/entries` | Lançamentos |
| PATCH/DELETE | `/cash/entries/:id` | Editar ou excluir lançamento |
| GET/POST | `/cash/categories` | Categorias |
| PATCH/DELETE | `/cash/categories/:id` | Editar ou excluir categoria |
| GET | `/cash/summary` | Totais por período |

### Relatórios

| Método | Rota | Função |
|--------|------|--------|
| GET | `/reports/cash-flow` | Fluxo de caixa |
| GET | `/reports/receivables-aging` | Aging AR |
| GET | `/reports/payables-due` | Vencimentos AP |

---

## 5. Menu admin (frontend)

Nova seção **Financeiro** no `AdminShell` (substitui item solto "Livro Caixa"):

```
Financeiro
├── Visão geral              /admin/financeiro
├── Contas bancárias         /admin/financeiro/contas
├── Extrato / movimentos     /admin/financeiro/movimentos
├── Conciliação bancária     /admin/financeiro/conciliacao   ← migrar de /admin/billing/reconciliation
├── Contas a receber         /admin/financeiro/a-receber
│   └── Mensalidades         /admin/billing/invoices         (até unificar)
├── Contas a pagar           /admin/financeiro/a-pagar
├── Livro caixa              /admin/financeiro/caixa         ← migrar de /admin/livro-caixa
└── Relatórios               /admin/financeiro/relatorios
```

Permissões (alvo): `finance.view`, `finance.reconciliation.operate`, `finance.payables.manage`, `billing.invoices.manage`.

---

## 6. Fluxo de conciliação (visão completa)

```
Extrato OFX/CSV/API
        │
        v
BankReconciliation + ReconciliationLines
        │
        v
suggestMatches() ──► candidatos:
        │            • MembershipInvoice (billing)
        │            • Receivable (AR avulso)
        │            • Payable (estorno/devolução)
        │            • CashEntry (caixa)
        │            • PaymentCharge.externalId (Pix e2e / Asaas)
        v
Admin confirma/rejeita
        │
        v
Baixa no título + AuditLog + atualiza BankMovement
```

Algoritmo de match: ver [bank-reconciliation.md](./bank-reconciliation.md).

---

## 7. Migração do código existente (Fase E)

| Hoje | Destino |
|------|---------|
| `backend/src/modules/reconciliation/` | `backend/src/modules/finance/reconciliation/` |
| `/api/admin/billing/reconciliations/*` | `/api/admin/finance/reconciliations/*` (alias legado temporário) |
| `/admin/billing/reconciliation` | `/admin/financeiro/conciliacao` + redirect |
| `markInvoicePaidFromReconciliation` | Mantém integração com Billing |

Ordem sugerida:

1. Criar rotas `/api/admin/finance` montadas em `index.ts`
2. Mover/alias rotas de conciliação
3. Nova árvore de menu Financeiro
4. Migrar Livro Caixa para `/admin/financeiro/caixa`
5. AP + contas bancárias

---

## 8. Integrações

| Provider | Uso no Financeiro |
|----------|-------------------|
| `ReconciliationProvider` | OFX, CSV, CNAB (futuro) |
| `BankingProvider` | Extrato API banco (futuro) |
| Asaas webhook | Baixa automática AR (Billing) |
| Billing | `membershipInvoices`, `paymentCharges` |

Ver [../integrations/banking-strategy.md](../integrations/banking-strategy.md).

---

## 9. Referências

- [billing.md](./billing.md) — mensalidades (subconjunto AR)
- [bank-reconciliation.md](./bank-reconciliation.md) — algoritmo de match
- [../implementation/15-modulo-financeiro.md](../implementation/15-modulo-financeiro.md) — plano de implementação
- [../implementation/16-ajuste-cadastro-transacoes.md](../implementation/16-ajuste-cadastro-transacoes.md) — ajuste do cadastro de transações
- [../architecture/modules.md](../architecture/modules.md) — mapa de módulos
