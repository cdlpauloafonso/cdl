# Etapa 15 — Módulo Financeiro

Plano de implementação do módulo Financeiro unificado (tesouraria, conciliação, AP/AR, caixa).

**Especificação de domínio:** [../modules/finance.md](../modules/finance.md)

**Status:** 🟡 F1+F2 concluídos · F3 API caixa iniciada (código local)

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
| **F3** | Migrar Livro Caixa para API + `/admin/financeiro/caixa` | F1 | 🟡 API pronta |
| **F4** | Contas bancárias + movimentos | F2 | ⚪ |
| **F5** | Contas a pagar (AP) | F4 | ⚪ |
| **F6** | AR unificado (mensalidades + títulos avulsos) | Billing estável | ⚪ |
| **F7** | Relatórios (fluxo de caixa, aging) | F3–F6 | ⚪ |

---

## F1 — Shell e rotas

- [x] `backend/src/routes/admin-finance.ts` montado em `/api/admin/finance`
- [x] Alias legado `/api/admin/billing/reconciliations/*` (mesmo router)
- [x] Menu `AdminShell`: seção **Financeiro**
- [x] Página `/admin/financeiro` (dashboard resumo)
- [x] Placeholders `/admin/financeiro/a-pagar`, `contas`, `relatorios`
- [x] Redirect `/admin/financeiro/caixa` → livro caixa legado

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
- [ ] UI consumir API (substituir Firestore client)
- [ ] Script backfill `tenantId` nos lançamentos legados
- [ ] Página definitiva em `/admin/financeiro/caixa`
- [ ] Redirect `/admin/livro-caixa` → nova rota

---

## F4 — Tesouraria

- [ ] Entidade `BankAccount`
- [ ] Import extrato vinculado à conta (reutiliza parsers OFX/CSV)
- [ ] UI contas + saldo

---

## F5 — Contas a pagar

- [ ] `payables`, `payablePayments`
- [ ] CRUD + baixa auditada
- [ ] Conciliação: match linha extrato → payable

---

## F6 — AR unificado

- [ ] Listagem `/admin/financeiro/a-receber` agrega `membershipInvoices` + `receivables`
- [ ] Link contextual para billing (detalhe mensalidade)

---

## F7 — Relatórios

- [ ] Fluxo de caixa (caixa + movimentos bancários)
- [ ] Aging recebíveis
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
- [08-associados-mensalidades.md](./08-associados-mensalidades.md) — Billing Etapa 8
- [bank-reconciliation.md](../modules/bank-reconciliation.md)
- [roadmap.md](./roadmap.md)
