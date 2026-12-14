# Etapa 8 — Associados e mensalidades

Documentação de domínio, tipos compartilhados e implementação progressiva do billing de associados.

**Status geral:** 🟡 **Fases A e B implementadas no código local** — pendente deploy, backfill em produção e fases C–F.

**Roadmap consolidado:** [roadmap.md](./roadmap.md)

---

## Objetivo da etapa

Especificar e implementar o módulo financeiro de associados (cadastro, planos, mensalidades, inadimplência, conciliação) alinhado à visão multi-tenant, mapeando o legado Firestore da CDL Paulo Afonso.

---

## Entregáveis

| Item | Caminho | Status |
|------|---------|--------|
| Módulo associados | `docs/modules/associates.md` | ✅ |
| Módulo billing | `docs/modules/billing.md` | ✅ (atualizar conforme fases) |
| Módulo collections | `docs/modules/collections.md` | ✅ spec |
| Conciliação bancária | `docs/modules/bank-reconciliation.md` | ✅ spec → **Etapa 15** [finance.md](../modules/finance.md) |
| Tipos TypeScript | `packages/core/src/` | ✅ |
| Backend associates | `backend/src/modules/associates/`, `routes/admin-associates.ts` | ✅ Fase A |
| Backend billing | `backend/src/modules/billing/`, `routes/admin-billing.ts` | ✅ Fase B |
| Admin UI financeiro | `frontend/src/app/admin/billing/`, `associados/financeiro/` | ✅ Fase B |
| Scripts operacionais | `scripts/backfill-*.mjs`, `sync-memberships*.mjs`, `generate-monthly-invoices.mjs` | ✅ A+B |

---

## Legado inventariado

### Firestore (existente)

- `associados`, `associadosCnpjIndex`, `solicitacoesAssociacao`, `planos`

### Firestore (Fase B — novo)

- `memberships` — vínculo associado ↔ plano
- `membershipInvoices` — fatura por competência (`YYYY-MM`)
- `auditLogs` — baixa manual e ações auditadas

### Frontend

- Cadastro e admin associados (legado + API list/get na Fase A)
- `area-associado` — informativo, sem login financeiro

### Ainda não implementado (Fases C–F)

- `PaymentCharge` + cobrança Asaas para mensalidade
- Régua de inadimplência (`CollectionRule`, worker)
- ~~Conciliação bancária~~ → **Etapa 15 Módulo Financeiro** ([15-modulo-financeiro.md](./15-modulo-financeiro.md))
- Portal associado autenticado com 2ª via

---

## Modelo alvo (resumo)

```
Associate ──► Membership ──► MembershipInvoice ──► PaymentCharge (Fase C)
                    │                  │
                    │                  └──► CollectionTimeline (Fase D)
                    └── AssociatePlan
```

Conciliação: ver **Etapa 15** — [finance.md](../modules/finance.md) (`BankReconciliation` → `ReconciliationLine` → `ReconciliationMatch`).

---

## MVP checklist — fases

### Fase A — Fundação (sem gateway) ✅ código · ⚠️ prod

- [x] Scripts backfill `tenantId` (`associados`, `planos`, `solicitacoesAssociacao`, `associadosCnpjIndex`)
- [x] Migração `amountCents` / `periodicity` em `planos`
- [x] API admin list/get associados (`GET /api/admin/associates`)
- [x] Tipos `@cdl/core` + path alias no backend
- [x] Novos cadastros gravam `tenantId` no frontend
- [ ] Executar backfill e migrate em Firestore **produção**
- [ ] Variáveis `DEFAULT_TENANT_ID` / `NEXT_PUBLIC_TENANT_ID` em prod

### Fase B — Mensalidade manual ✅ código · ⚠️ prod

- [x] Coleções `memberships`, `membershipInvoices`, `auditLogs`
- [x] API `/api/admin/billing/*` (CRUD memberships, faturas, job, baixa manual)
- [x] Scripts `sync-memberships-from-associados.mjs`, `generate-monthly-invoices.mjs`
- [x] Admin `/admin/billing/invoices` e `/admin/associados/financeiro`
- [x] Regras Firestore (arquivos locais)
- [ ] Publicar regras + redeploy API e frontend
- [ ] Rodar sync + generate em produção

### Fase C — Asaas ✅ código · ⚠️ prod

- [x] Handler webhook billing via `cdl:billing:` (separado de inscrição)
- [x] `paymentCharges` + idempotency key
- [x] `POST /api/admin/billing/invoices/:id/charge` (pix | boleto)
- [x] Baixa automática via webhook + audit log
- [x] UI Pix/Boleto em `/admin/billing/invoices`
- [ ] Webhook Asaas configurado (sandbox/prod)
- [ ] Teste E2E pagamento → webhook

### Fase D — Inadimplência ✅ (código local)

- [x] `CollectionRule` default por tenant (D-7, D-3, D0, D+3, D+7, D+15, D+30)
- [x] Worker régua (e-mail via Resend; WhatsApp stub)
- [x] Link `/pagar?t={token}` + API pública `GET /api/public/billing/pay/:token`
- [x] `CollectionTimeline` + rotas admin (`run-collections`, timeline por fatura)
- [x] CLI `npm run billing:collections`
- [x] UI: botão "Rodar régua" + modal timeline em `/admin/billing/invoices`
- [ ] Cron no servidor (aaPanel / PM2) — agendar diário
- [ ] Teste E2E envio de e-mail em sandbox

### Fase F — Portal associado ⚪

- [ ] Auth associado (magic link / convite)
- [ ] Ver faturas e 2ª via
- [ ] Preferências de canal (LGPD)

### Conciliação bancária — movida para Etapa 15

Implementação local (ex-Fase E) permanece temporariamente em `/admin/billing/reconciliation` até migração para `/admin/financeiro/conciliacao`. Ver [15-modulo-financeiro.md](./15-modulo-financeiro.md).

---

## Decisões de design

1. **Valores em centavos** (`amountCents`) internamente; legado `preco: string` mantido para compatibilidade UI.
2. **Separação evento vs mensalidade** — handlers webhook distintos; mesma credencial Asaas por tenant.
3. **Baixa manual sempre auditada** — coleção `auditLogs` via Admin SDK.
4. **CNPJ index** — exists-only; `tenantId` no documento (path multi-tenant futuro).
5. **Fase B sem gateway** — quitação só manual; Fase C introduz cobrança real.
6. **Vencimento padrão** — dia 10 da competência (`YYYY-MM`).

---

## Riscos e dívidas

| Risco | Mitigação |
|-------|-----------|
| `plano` string inconsistente | `sync-memberships` por nome; migrar para `planId` no associado |
| CRUD associados no cliente | Etapa 10 — API completa |
| Webhook Asaas sem namespace | Fase C — discriminar `inscription` vs `billing` |
| Código não commitado | Commit autorizado pelo responsável quando estável |

---

## Verificação

```bash
npx --prefix backend tsc --noEmit -p packages/core/tsconfig.json
npm run dev:api   # testar GET /api/admin/billing/invoices (com token admin)
```

---

## Próximo passo recomendado

1. **Operacional:** deploy Fases A+B (regras, API, frontend, scripts em prod).
2. **Código:** iniciar **Fase C (Asaas)** ou **Etapa 9** (eventos), conforme prioridade do responsável.

Ver [roadmap.md](./roadmap.md) para ordem global das etapas 9–14.

---

## Referências

- [roadmap.md](./roadmap.md)
- [06-modelo-multitenant.md](./06-modelo-multitenant.md)
- [07-integrations-interactions.md](./07-integrations-interactions.md)
- `docs/modules/associates.md`, `docs/modules/billing.md`
