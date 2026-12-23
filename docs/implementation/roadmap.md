# Roadmap de implementação — CDL Platform

Última revisão: **2026-12-11** (mapa de oportunidades GTM + ordem das dores operacionais).

Este documento consolida o plano das **Etapas 0–15** e as **subfases** da Etapa 8 (associados e mensalidades). Para detalhes de cada etapa concluída, ver `docs/implementation/`.

**Comercial (GTM):** prioridades em **[mapa-oportunidades.md](./mapa-oportunidades.md)** · spec **[../superpowers/specs/2026-12-11-gtm-comercial-design.md](../superpowers/specs/2026-12-11-gtm-comercial-design.md)** · plano **[../superpowers/plans/2026-12-12-gtm-comercial.md](../superpowers/plans/2026-12-12-gtm-comercial.md)** · checklist **[../deployment/gtm-go-live-checklist.md](../deployment/gtm-go-live-checklist.md)** · verificação **[../deployment/relatorio-verificacao-gtm-2026-12-14.md](../deployment/relatorio-verificacao-gtm-2026-12-14.md)**. Ordem das dores: (1) fechar mês → (2) inadimplência → (3) caixa.

---

## Visão geral

| Etapa | Tema | Status | Relatório |
|-------|------|--------|-----------|
| **0** | Auditoria inicial | ✅ Concluída | [00-auditoria-inicial.md](./00-auditoria-inicial.md) |
| **1** | Higiene e segurança | ✅ Concluída (local) | [01-higiene-seguranca.md](./01-higiene-seguranca.md) |
| **2** | Documentação IA | ✅ Concluída (local) | [02-documentacao-ia.md](./02-documentacao-ia.md) |
| **3** | Cursor Rules | ✅ Concluída (local) | [03-cursor-rules.md](./03-cursor-rules.md) |
| **4** | Preparação monorepo | ✅ Concluída (local) | [04-monorepo-preparacao.md](./04-monorepo-preparacao.md) |
| **5** | Docker / ambiente local | ✅ Concluída (local) | [05-docker-ambiente-local.md](./05-docker-ambiente-local.md) |
| **6** | Modelo multi-tenant | ✅ Especificação (local) | [06-modelo-multitenant.md](./06-modelo-multitenant.md) — **domínio próprio por cliente** |
| **7** | Integrações e interações | ✅ Interfaces (local) | [07-integrations-interactions.md](./07-integrations-interactions.md) |
| **8** | Associados e mensalidades (Billing) | 🟡 **Em andamento** | [08-associados-mensalidades.md](./08-associados-mensalidades.md) |
| **9** | Eventos e certificados | ⚪ Pendente | — |
| **10** | Backend modular | ⚪ Pendente | — |
| **11** | Frontend modular | ⚪ Pendente | — |
| **12** | Superadmin | ⚪ Pendente | [12-superadmin-onboarding.md](./12-superadmin-onboarding.md) · [superadmin.md](../modules/superadmin.md) |
| **13** | CI/CD | ⚪ Pendente | — |
| **14** | Consolidação e release | ⚪ Pendente | Este arquivo (vivo) |
| **15** | **Módulo Financeiro** | ⚪ Planejado | [15-modulo-financeiro.md](./15-modulo-financeiro.md) |

**Legenda:** ✅ concluída no repositório local · 🟡 parcial · ⚪ não iniciada · ⚠️ pendente deploy/produção

---

## Etapa 8 — Associados e mensalidades (detalhe)

Objetivo: evoluir legado Firestore para domínio multi-tenant com mensalidades rastreáveis.

### Progresso por fase

| Fase | Escopo | Código | Produção | Notas |
|------|--------|--------|----------|-------|
| **A** | Fundação `tenantId`, planos em centavos, API list/get associados | ✅ | ⚠️ | Scripts de backfill **não executados** em Firestore prod |
| **B** | Membership, faturas manuais, audit log, admin financeiro | ✅ | ⚠️ | Regras Firestore escritas; **publicar** + redeploy API/FE |
| **C** | Asaas: `PaymentCharge`, webhook billing, boleto/Pix | ✅ código | ⚠️ | Sandbox Asaas + webhook local |
| **D** | Régua de inadimplência (e-mail → WhatsApp) | ✅ código | ⚠️ | `CollectionRule`, worker |
| **F** | Portal associado autenticado (2ª via) | ⚪ | — | Depende de auth associado |

> **Conciliação bancária (ex-Fase E)** foi movida para **[Etapa 15 — Módulo Financeiro](./15-modulo-financeiro.md)**. O código local existe em `backend/src/modules/reconciliation/` e `/admin/billing/reconciliation` (destino: `/admin/financeiro/conciliacao`).

### Fase A — checklist

- [x] Scripts `backfill-tenant-associates.mjs`, `migrate-planos-associate-plan.mjs`
- [x] `tenantId` em novos cadastros (frontend)
- [x] `GET /api/admin/associates`, `GET /api/admin/associates/:id`
- [x] Tipos `@cdl/core`
- [ ] **Operacional:** rodar backfill em `sitecdl` (prod)
- [ ] **Operacional:** `DEFAULT_TENANT_ID` / `NEXT_PUBLIC_TENANT_ID` nos `.env` de prod

### Fase B — checklist

- [x] Modelos Postgres `Membership`, `MembershipInvoice`, `PaymentCharge`, `PaymentAttempt`, `PaymentAdjustment`, `BillingAuditLog`, `BillingWebhookEvent` — migrado de Firestore para Postgres antes do primeiro deploy (nunca chegou a rodar em produção como coleções Firestore; ver princípio #3 de `product-vision.md`, "backend/Postgres como fonte da verdade para dinheiro"). Associados/planos (catálogo) permanecem no Firestore, referenciados por id como string.
- [x] API `/api/admin/billing/*` (faturas, memberships, job gerar, baixa manual)
- [x] Scripts `sync-memberships-from-associados.mjs`, `generate-monthly-invoices.mjs` (leem `associados`/`planos` do Firestore, escrevem via `@prisma/client`)
- [x] Admin `/admin/billing/invoices`, `/admin/associados/financeiro`
- [x] Dedupe atômico de webhook Asaas via constraint única (`BillingWebhookEvent.id`), substituindo o padrão check-then-write do Firestore
- [ ] **Operacional:** rodar `npx prisma db push` (dentro de `backend/`) contra o `DATABASE_URL` de produção **antes** do primeiro deploy com este código — sem isso as tabelas novas não existem e a API quebra em runtime. Não há histórico de `prisma migrate`; o deploy (`backend/scripts/deploy.sh`) só roda `prisma generate`, não aplica schema.
- [ ] **Operacional:** redeploy backend + frontend
- [ ] **Operacional:** `sync:memberships` + `billing:generate` em prod

### Isolamento de credenciais por tenant (Asaas/Sicoob/ComunicaChat) — checklist

- [x] `tenantAdmins/{tenantId}__{uid}` (Firestore) + middleware `requireTenantAccess`
  (`backend/src/lib/tenant-access.ts`) — só quem tem vínculo ativo (ou é superadmin da
  plataforma) lê/escreve credenciais de um tenant.
- [x] `integrations/{provider}` → `integrations/{tenantId}__{provider}` nos três provedores já
  construídos.
- [x] Regras do Firestore: `tenantAdmins/{membershipId}` bloqueado do cliente (`if false`).
- [ ] **Operacional:** rodar `scripts/backfill-tenant-integrations.mjs` (sem `--dry-run`) contra o
  Firestore de produção **antes** do deploy — copia os docs legados `integrations/{asaas,sicoob,
  comunicachat}` para `integrations/cdl-paulo-afonso__{provider}`. Sem isso, as credenciais
  atuais (Asaas/ComunicaChat) somem da visão do admin no novo path.
- [ ] **Operacional:** rodar `scripts/grant-tenant-admin.js --tenant=cdl-paulo-afonso
  <email-do-admin-atual>` contra produção **antes** do deploy — sem isso, o admin da CDL fica
  bloqueado (403) das telas de credencial assim que o middleware entrar em produção.
- [ ] **Operacional:** redeploy backend + publicar `firestore.rules`

### Fases C–F — próximo trabalho (ordem sugerida)

> **Atualizado 2026-12-11:** alinhar à onda GTM do [mapa-oportunidades.md](./mapa-oportunidades.md). Código C/D já existe localmente — o gargalo é **produção** + gaps O3/O8.

1. **GTM-1 / Deploy A–C** — cobrança automática em prod (webhook billing, generate, charge) + **O3 prévia de competência**.
2. **GTM-2 / Deploy D** — régua + `/pagar` + **O8 painel inadimplência**; cron diário.
3. **GTM-3 / Etapa 15 F3–F4** — UI caixa, contas bancárias, conciliação em uso (F2 já no código).
4. **GTM-4 / Fase F** — portal associado autenticado (2ª via), após GTM-1+2 estáveis.
5. Não iniciar ERP profundo (orçamento, NFS-e, DRE) antes do checklist comercial do mapa.

---

## Etapa 15 — Módulo Financeiro (resumo)

Objetivo: tesouraria, conciliação, AP/AR, caixa e relatórios — unificando Livro Caixa legado e conciliação.

| Fase | Escopo | Status |
|------|--------|--------|
| **F1** | Menu + rotas `/api/admin/finance` | ✅ |
| **F2** | Conciliação (migrar ex-Fase E) | ✅ código · ⚠️ deploy |
| **F3** | Livro Caixa → API | 🟡 UI migrada; cadastro novo no código local |
| **F3b** | Ajuste do cadastro de transações | 🟡 código local · [16-ajuste-cadastro-transacoes.md](./16-ajuste-cadastro-transacoes.md) |
| **F4** | Contas bancárias + movimentos | 🟡 contas e saldo no código local |
| **F5** | Contas a pagar | 🟡 despesas em aberto via transações |
| **F6** | AR unificado | 🟡 receitas avulsas; mensalidades no Billing |
| **F7** | Relatórios | 🟡 competência, fluxo e vencidos; falta exportação |

Detalhe: [15-modulo-financeiro.md](./15-modulo-financeiro.md) · ajuste do cadastro: [16-ajuste-cadastro-transacoes.md](./16-ajuste-cadastro-transacoes.md) · domínio: [../modules/finance.md](../modules/finance.md)

---

## Etapas 9–14 (resumo)

### Etapa 9 — Eventos e certificados

- Consolidar documentação de domínio (além do legado já em produção).
- Templates de certificado por tenant; melhorias de lote e idempotência.
- Alinhar inscrições públicas com `tenantId` e API (risco C1 da auditoria).

### Etapa 10 — Backend modular

- Extrair rotas de `backend/src/routes/` para `modules/*` com services/repositories.
- Associados: mover create/update/delete para API (hoje parcialmente no cliente Firestore).
- Middleware `resolveTenant` (ver `docs/architecture/tenant-resolution.md`).

### Etapa 11 — Frontend modular

- Quebrar `firestore.ts` (god module).
- Módulos `apps/web` ou `frontend/src/modules/*` por domínio.
- Static export vs edge para multi-tenant; **admin em host dedicado** (`admin.{cliente}`) com tema por tenant.

### Etapa 12 — Superadmin

- Instituições, **domínios por tenant** (site + admin + API), `TenantModule`, planos comerciais.
- Onboarding DNS/SSL e verificação de domínio → **[12-superadmin-onboarding.md](./12-superadmin-onboarding.md)**
- Módulo: **[../modules/superadmin.md](../modules/superadmin.md)**
- Branding white-label (`TenantSetting`).
- Impersonação auditada.

### Etapa 13 — CI/CD

- Pipeline build/test/deploy (Vercel + aaPanel).
- Lint unificado, typecheck monorepo, smoke tests.
- Gate para publicar `firestore.rules`.

### Etapa 14 — Consolidação

- Revisar este roadmap a cada release.
- Métricas de sucesso (`docs/architecture/product-vision.md`).
- Plano de onboarding do 2º tenant.

---

## Maturidade dos módulos (hoje)

| Módulo | Produção CDL | Código local (não deployado) |
|--------|--------------|------------------------------|
| CMS institucional | ✅ Postgres + admin | — |
| Eventos / inscrições | ✅ Firestore + API | — |
| Pagamento Asaas (eventos) | ✅ | — |
| Certificados / Resend | ✅ | — |
| Credenciamento | ✅ | — |
| Associados (cadastro) | ✅ Firestore client | API list/get admin |
| **Mensalidades (billing)** | ❌ | Fases A–D (manual + Asaas + régua) |
| **Conciliação / Financeiro** | ❌ | Fase E código local → migrar Etapa 15 |
| **Livro Caixa** | ✅ Firestore client | Migrar Etapa 15 F3 |
| Multi-tenant runtime | ❌ | `tenantId` em metadados + scripts |
| Integrações (pacote) | Parcial (rotas legadas) | `@cdl/integrations` interfaces |
| Superadmin | ❌ | — |
| Auditoria financeira | ❌ | `auditLogs` (baixa manual) |

---

## Dívidas técnicas prioritárias

| ID | Item | Etapa alvo | Severidade |
|----|------|------------|------------|
| C1 | Inscrições públicas listáveis no Firestore | 9 / 10 | Alta |
| C3 | Webhook Asaas sem token obrigatório | 7 / 10 | Alta |
| D1 | `firestore.ts` god module (~2000 linhas) | 11 | Média |
| D2 | CRUD associados no cliente Firestore | 10 | Média |
| D3 | Dupla auth (Firebase + JWT Prisma) | 10 | Média |
| D4 | `plano` string vs `planId` em associados legados | 8 (pós-B) | Média |
| D5 | Conteúdo Etapas 1–8 sem commit no Git | — | Operacional |

---

## Operacional CDL (fora do roadmap de código)

Itens de infra/deploy do piloto — não bloqueiam Fase C, mas bloqueiam **uso** das Fases A+B:

- [ ] DNS `apiassas.cdlpauloafonso.com` → aaPanel
- [ ] SSL + Nginx + PM2 no aaPanel
- [ ] `NEXT_PUBLIC_API_URL` no Vercel + redeploy
- [ ] Webhook Asaas registrado e testado
- [ ] Publicar `firestore.rules` (incl. `inscriptionLimitValue` e coleções billing)
- [ ] Plano Blaze Firebase se cota diária estourar

---

## Comandos úteis (Etapa 8)

```bash
# Fundação
npm run backfill:tenant -- --dry-run
npm run migrate:planos -- --dry-run

# Mensalidades
npm run sync:memberships -- --dry-run
npm run billing:generate -- --dry-run

# Dev local
npm run dev:api    # backend :4000
npm run dev:web    # frontend :3000
docker compose up -d
```

---

## Referências

- Visão de produto: `docs/architecture/product-vision.md`
- Módulos: `docs/architecture/modules.md`
- Associados: `docs/modules/associates.md`
- Billing: `docs/modules/billing.md`
- **Financeiro:** `docs/modules/finance.md`
- AGENTS: `AGENTS.md`
