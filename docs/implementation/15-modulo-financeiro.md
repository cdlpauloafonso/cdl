# Etapa 15 — Módulo Financeiro

Plano de implementação do módulo Financeiro unificado (tesouraria, conciliação, AP/AR, caixa).

**Especificação de domínio:** [../modules/finance.md](../modules/finance.md)

**Status:** 🟡 F1+F2 concluídos · F3 UI do caixa via API · F3b cadastro novo no código local, ainda não publicado

**Ajuste do cadastro:** [16-ajuste-cadastro-transacoes.md](./16-ajuste-cadastro-transacoes.md)

---

## Objetivo

Consolidar gestão financeira da instituição em um módulo próprio, absorvendo:

- **Conciliação bancária** (ex-Fase E da Etapa 8);
- **Livro Caixa** legado (`/admin/livro-caixa`);
- evolução futura de **contas a pagar**, **tesouraria** e **relatórios**.

Billing (Etapa 8) permanece focado em **mensalidades de associados**; Financeiro referencia faturas na conciliação.

---

## Fases de implementação

| Fase | Escopo | Depende de | Status |
|------|--------|------------|--------|
| **F1** | Shell: menu Financeiro, rotas API `/finance`, redirects | Deploy Etapa 8 | ✅ |
| **F2** | Migrar conciliação (backend + UI → `/admin/financeiro/conciliacao`) | F1 | ✅ |
| **F3** | Migrar Livro Caixa para API + `/admin/financeiro/caixa` | F1 | 🟡 UI migrada; cadastro de transação incompleto |
| **F3b** | Ajuste do cadastro de transações (competência, baixa, parcelas, contas, anexos) | F3, F4 | 🟡 código local; falta publicar e aplicar as tabelas |
| **F4** | Contas bancárias + movimentos | F2 | 🟡 contas e saldo no código local; extrato ainda sem vínculo de conta |
| **F5** | Contas a pagar (AP) | F4 | 🟡 despesas em aberto via transações, código local |
| **F6** | AR unificado (mensalidades + títulos avulsos) | Billing estável | 🟡 receitas avulsas no código local; mensalidades seguem no Billing |
| **F7** | Relatórios (fluxo de caixa, aging) | F3–F6 | 🟡 relatórios no código local; falta exportação |

---

## F1 — Shell e rotas

- [x] `backend/src/routes/admin-finance.ts` montado em `/api/admin/finance`
- [x] Alias legado `/api/admin/billing/reconciliations/*` (mesmo router)
- [x] Menu `AdminShell`: seção **Financeiro**
- [x] Página `/admin/financeiro` (dashboard resumo)
- [x] Placeholders `/admin/financeiro/a-pagar`, `contas`, `relatorios`
- [x] Redirect `/admin/livro-caixa` → `/admin/financeiro/caixa`

---

## F2 — Conciliação (migrar ex-Fase E)

- [x] Rotas extraídas em `backend/src/routes/finance/reconciliation-routes.ts`
- [x] Rotas primárias em `admin-finance.ts`
- [x] UI em `frontend/src/app/admin/financeiro/conciliacao/`
- [x] Redirect `/admin/billing/reconciliation` → nova rota
- [x] `finance-admin-api.ts` (API `/api/admin/finance`)
- [ ] Mover módulo para `backend/src/modules/finance/reconciliation/` (opcional)
- [ ] Teste E2E pós-deploy

---

## F3 — Livro Caixa

Legado: `getTransacoesLivroCaixa()` no cliente Firestore.

- [x] API `/api/admin/finance/cash/*` (coleções legadas `transacoes_livro_caixa`, `categorias_livro_caixa`)
- [x] Resumo no dashboard `/admin/financeiro`
- [x] UI consumir API (substituir Firestore client)
- [ ] Script backfill `tenantId` nos lançamentos legados
- [x] Página definitiva em `/admin/financeiro/caixa`
- [x] Redirect `/admin/livro-caixa` → nova rota
- [ ] Cadastro de transação completo — ver [16-ajuste-cadastro-transacoes.md](./16-ajuste-cadastro-transacoes.md)

O código local já abre o cadastro novo em `/admin/financeiro/caixa`. Produção ainda usa o modal legado até a publicação da API, das tabelas e do frontend.

---

## F4 — Tesouraria

- [x] Contas financeiras no PostgreSQL (`FinanceAccount`: banco, caixa e carteira)
- [ ] Import extrato vinculado à conta (reutiliza parsers OFX/CSV)
- [x] UI contas + saldo pelas baixas

---

## F5 — Contas a pagar

- [x] Despesas em aberto em `/admin/financeiro/a-pagar`, usando as transações
- [x] Cadastro e baixa auditada no formulário da transação
- [x] Conciliação: match linha extrato → transação, com motivo se o valor diferir

---

## F6 — AR unificado

- [x] Listagem `/admin/financeiro/a-receber` das receitas avulsas em aberto
- [x] Link para mensalidades no Billing
- [ ] Agregar `membershipInvoices` na mesma listagem

---

## F7 — Relatórios

- [x] Resultado por competência e fluxo de caixa por data de pagamento
- [x] Vencidos e saldo em aberto
- [ ] Export CSV/PDF

---

## Verificação

```bash
npm run validate:reconciliation --prefix backend   # parsers (até migrar path)
npm run typecheck
```

---

## Referências

- [finance.md](../modules/finance.md)
- [16-ajuste-cadastro-transacoes.md](./16-ajuste-cadastro-transacoes.md) — cadastro completo de transações
- [08-associados-mensalidades.md](./08-associados-mensalidades.md) — Billing Etapa 8
- [bank-reconciliation.md](../modules/bank-reconciliation.md)
- [roadmap.md](./roadmap.md)
