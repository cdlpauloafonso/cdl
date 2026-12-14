# GTM Comercial (mensalidades + inadimplência) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o SaaS comercializável no piloto CDL: fechar competência de mensalidades (gerar → cobrar → baixar) com prévia, e enxergar/recuperar inadimplência (régua e-mail + painel aging + `/pagar`).

**Architecture:** Reutilizar billing/collections já no Postgres (`MembershipInvoice`, `PaymentCharge`, scheduler). Novas peças de produto: (1) prévia de competência agregando memberships ativas × faturas do período; (2) aging por `associateId` sobre faturas `open`/`overdue`. Deploy operacional A–D é parte do plano, não só código.

**Tech Stack:** Express + Prisma + Postgres, Firestore (associados/planos), Asaas webhook, Resend, Next.js admin, scripts root `npm run sync:memberships` / `billing:generate` / `billing:collections`.

**Spec:** `docs/superpowers/specs/2026-12-11-gtm-comercial-design.md`  
**Mapa:** `docs/implementation/mapa-oportunidades.md` (O1–O3, O7–O10)

## Global Constraints

- Dinheiro só em Postgres; valores em centavos (integer).
- Toda query/escrita financeira filtra `tenantId`.
- Webhook billing separado de inscrição; baixa duplicada proibida (idempotência).
- Baixa manual sempre com audit log.
- GTM-1 = deploy A–C + O3; O4 incremental fora deste plano.
- GTM-2 = e-mail obrigatório; WhatsApp best-effort.
- Primeira venda = tenant `cdl-paulo-afonso` apenas; GTM-3/4 fora deste plano.
- Commit/push só com autorização explícita do responsável.

## Review Focus

- Competência inválida / vazia na prévia → 400, nunca 500 silencioso.
- Membership ativa sem fatura no período → bucket `not_invoiced` (Não faturada).
- Fatura `cancelled` / `written_off` → não contar como a faturar nem como em aberto no aging.
- Aging agrupa só `open` + `overdue` do tenant; nunca misturar outro `tenantId`.
- Régua: fatura já `paid` no meio do run → timeline `skipped`, sem segundo e-mail.

## File map (unidades)

| Unidade | Responsabilidade |
|---------|------------------|
| `backend/src/modules/billing/billing-preview.ts` | Classificar memberships × invoices da competência |
| `backend/src/modules/billing/invoice-repository.ts` | Já existe generate/list; preview consome `listMemberships` + `listInvoices` |
| `backend/src/modules/billing/aging.ts` | Agregar inadimplência por associado |
| `backend/src/routes/admin-billing.ts` | Rotas `GET /preview` e `GET /aging` |
| `frontend/src/lib/billing-admin-api.ts` | Clientes tipados das novas rotas |
| `frontend/src/app/admin/billing/invoices/page.tsx` | Bloco UI prévia (O3) |
| `frontend/src/app/admin/billing/inadimplencia/page.tsx` | Painel aging + CSV (O8) |
| `frontend/src/app/admin/AdminShell.tsx` | Link de menu Inadimplência |
| `docs/deployment/gtm-go-live-checklist.md` | Checklist operacional A–D + demo 15 min |
| `backend/src/modules/billing/billing-preview.test.ts` | Testes `node:test` da classificação |
| `backend/src/modules/billing/aging.test.ts` | Testes do agregador |

---

### Task 1: Prévia de competência — núcleo puro (O3)

**Files:**
- Create: `backend/src/modules/billing/billing-preview.ts`
- Create: `backend/src/modules/billing/billing-preview.test.ts`
- Modify: `backend/package.json` (script `test:billing`)

**Interfaces:**
- Produces:
  - `export type PreviewBucket = 'not_invoiced' | 'open' | 'overdue' | 'paid' | 'other'`
  - `export type BillingPreviewRow = { membershipId: string; associateId: string; associateName?: string; amountCents: number; bucket: PreviewBucket; invoiceId?: string; invoiceStatus?: string }`
  - `export type BillingPreviewResult = { billingPeriod: string; counts: Record<PreviewBucket, number>; totalsCents: Record<PreviewBucket, number>; rows: BillingPreviewRow[] }`
  - `export function classifyBillingPreview(input: { billingPeriod: string; memberships: Array<{ id: string; associateId: string; amountCents?: number | null }>; invoices: Array<{ id: string; membershipId: string; associateId: string; associateName?: string; amountCents: number; status: string }>; associateNames?: Record<string, string> }): BillingPreviewResult`
- Mapping: sem fatura → `not_invoiced`; `open` → `open`; `overdue` → `overdue`; `paid` → `paid`; demais status de fatura existente → `other`. Uma membership → no máximo uma linha (fatura do período se houver).

- [x] **Step 1: Write the failing test**

```ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyBillingPreview } from './billing-preview.js';

describe('classifyBillingPreview', () => {
  it('puts active membership without invoice in not_invoiced', () => {
    const r = classifyBillingPreview({
      billingPeriod: '2026-12',
      memberships: [{ id: 'm1', associateId: 'a1', amountCents: 10000 }],
      invoices: [],
    });
    assert.equal(r.counts.not_invoiced, 1);
    assert.equal(r.rows[0].bucket, 'not_invoiced');
  });

  it('classifies open and paid invoices', () => {
    const r = classifyBillingPreview({
      billingPeriod: '2026-12',
      memberships: [
        { id: 'm1', associateId: 'a1', amountCents: 10000 },
        { id: 'm2', associateId: 'a2', amountCents: 20000 },
      ],
      invoices: [
        { id: 'i1', membershipId: 'm1', associateId: 'a1', amountCents: 10000, status: 'open' },
        { id: 'i2', membershipId: 'm2', associateId: 'a2', amountCents: 20000, status: 'paid' },
      ],
    });
    assert.equal(r.counts.open, 1);
    assert.equal(r.counts.paid, 1);
    assert.equal(r.totalsCents.paid, 20000);
  });

  it('maps cancelled invoice to other and does not treat as not_invoiced', () => {
    const r = classifyBillingPreview({
      billingPeriod: '2026-12',
      memberships: [{ id: 'm1', associateId: 'a1', amountCents: 5000 }],
      invoices: [
        { id: 'i1', membershipId: 'm1', associateId: 'a1', amountCents: 5000, status: 'cancelled' },
      ],
    });
    assert.equal(r.counts.not_invoiced, 0);
    assert.equal(r.counts.other, 1);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `cd backend && npx tsx --test src/modules/billing/billing-preview.test.ts`  
Expected: FAIL (módulo inexistente)

- [x] **Step 3: Implement `classifyBillingPreview` in `billing-preview.ts`**

Implementação pura (sem Prisma/Firestore). Inicializar `counts`/`totalsCents` com zero para todos os buckets.

- [x] **Step 4: Run test to verify it passes**

Run: `cd backend && npx tsx --test src/modules/billing/billing-preview.test.ts`  
Expected: PASS

- [ ] **Step 5: Add script and commit (quando autorizado)**

```bash
# package.json scripts: "test:billing": "tsx --test src/modules/billing/*.test.ts"
git add backend/src/modules/billing/billing-preview.ts backend/src/modules/billing/billing-preview.test.ts backend/package.json
git commit -m "feat(billing): classify competência preview buckets (O3)"
```

---

### Task 2: API `GET /api/admin/billing/preview` (O3)

**Files:**
- Modify: `backend/src/modules/billing/billing-preview.ts` (adicionar `buildBillingPreview(tenantId, billingPeriod)`)
- Modify: `backend/src/routes/admin-billing.ts`

**Interfaces:**
- Consumes: `classifyBillingPreview`, `listMemberships(tenantId, { status: 'active' })`, `listInvoices(tenantId, { billingPeriod })`
- Produces: `export async function buildBillingPreview(tenantId: string, billingPeriod: string): Promise<BillingPreviewResult>`
- Route: `GET /preview?billingPeriod=YYYY-MM` (default `currentBillingPeriod()`), auth admin já no router; responde `{ tenantId, preview }`

- [ ] **Step 1: Implement `buildBillingPreview`**

Carregar memberships ativas + faturas do período; opcionalmente enriquecer nomes via `associateName` das faturas ou campo já em membership. Rejeitar período que não case `/^\d{4}-\d{2}$/` com `throw new Error('Competência inválida (use YYYY-MM).')`.

- [ ] **Step 2: Wire route before `/:invoiceId` routes that could shadow**

Inserir `router.get('/preview', ...)` junto aos jobs (após listagens estáticas). Em erro de competência → 400; demais → 500.

- [ ] **Step 3: Smoke manual local**

Run: com API no ar e token admin, `GET /api/admin/billing/preview?billingPeriod=2026-12`  
Expected: 200 com `counts` e `rows`

- [ ] **Step 4: Commit (quando autorizado)**

```bash
git add backend/src/modules/billing/billing-preview.ts backend/src/routes/admin-billing.ts
git commit -m "feat(billing): admin preview endpoint for competência (O3)"
```

---

### Task 3: UI prévia na tela de faturas (O3)

**Files:**
- Modify: `frontend/src/lib/billing-admin-api.ts`
- Modify: `frontend/src/app/admin/billing/invoices/page.tsx`

**Interfaces:**
- Produces: `fetchBillingPreview(billingPeriod?: string): Promise<BillingPreviewResult>` → `GET /api/admin/billing/preview`
- UI: card acima da lista com competência (input `YYYY-MM`, default mês atual), contadores Não faturada / Aberta / Vencida / Paga / Outros, botão existente “Gerar faturas” permanece; após gerar, recarregar prévia + lista

- [ ] **Step 1: Add `fetchBillingPreview` to `billing-admin-api.ts`**

Tipos espelhando `BillingPreviewResult` / buckets.

- [ ] **Step 2: Render preview card on invoices page**

Labels PT: `not_invoiced` → “Não faturada”; `open` → “Aberta”; `overdue` → “Vencida”; `paid` → “Paga”; `other` → “Outros”. Mostrar totais em R$ via `formatCentsBRL`.

- [ ] **Step 3: Verify in browser**

Abrir `/admin/billing/invoices`, mudar competência, conferir contadores coerentes com a lista filtrada.

- [ ] **Step 4: Commit (quando autorizado)**

```bash
git add frontend/src/lib/billing-admin-api.ts frontend/src/app/admin/billing/invoices/page.tsx
git commit -m "feat(admin): billing competência preview UI (O3)"
```

---

### Task 4: Aging por associado — núcleo + API (O8)

**Files:**
- Create: `backend/src/modules/billing/aging.ts`
- Create: `backend/src/modules/billing/aging.test.ts`
- Modify: `backend/src/routes/admin-billing.ts`

**Interfaces:**
- Produces:
  - `export type AgingRow = { associateId: string; associateName: string; invoiceCount: number; totalCents: number; oldestDueDate: string; maxDaysOverdue: number }`
  - `export type AgingResult = { asOf: string; rows: AgingRow[]; totalCents: number; associateCount: number }`
  - `export function aggregateAging(input: { asOf: string; invoices: Array<{ associateId: string; associateName?: string; amountCents: number; dueDate: string; status: string }> }): AgingResult`
- Regra: incluir só `status === 'open' || status === 'overdue'`. `maxDaysOverdue = max(0, days from dueDate to asOf)`. Sem multa/acréscimo automático (spec).
- Route: `GET /aging` → carrega invoices open+overdue do tenant (duas queries ou filter in-memory), agrega, ordena por `totalCents` desc. Resposta `{ tenantId, aging }`

- [ ] **Step 1: Write failing tests for `aggregateAging`**

Casos: duas faturas do mesmo associado somam; `cancelled` ignorada; `maxDaysOverdue` correto para dueDate no passado; tenant vazio → totals 0.

- [ ] **Step 2: Run tests — expect FAIL**

Run: `cd backend && npx tsx --test src/modules/billing/aging.test.ts`

- [ ] **Step 3: Implement `aggregateAging` + `buildAging(tenantId, asOf?)` + route `GET /aging`**

- [ ] **Step 4: Run tests — expect PASS**

- [ ] **Step 5: Commit (quando autorizado)**

```bash
git add backend/src/modules/billing/aging.ts backend/src/modules/billing/aging.test.ts backend/src/routes/admin-billing.ts backend/package.json
git commit -m "feat(billing): aging by associate for inadimplência (O8)"
```

---

### Task 5: UI painel inadimplência + CSV (O8)

**Files:**
- Create: `frontend/src/app/admin/billing/inadimplencia/page.tsx`
- Modify: `frontend/src/lib/billing-admin-api.ts`
- Modify: `frontend/src/app/admin/AdminShell.tsx` (link “Inadimplência” sob Billing)

**Interfaces:**
- Produces: `fetchBillingAging(): Promise<AgingResult>`
- Página: tabela associateName, invoiceCount, total, oldestDueDate, maxDaysOverdue; botão Exportar CSV (cliente); link para `/admin/billing/invoices?associateId=` se a lista já filtrar — senão link genérico à lista de faturas
- Botão “Rodar régua” pode reutilizar `runCollectionsJobViaAdminApi` já existente

- [ ] **Step 1: Client API + página + nav**

- [ ] **Step 2: Verify**

Com faturas overdue de teste, painel lista totais; CSV baixa com cabeçalhos `associateId,associateName,invoiceCount,totalCents,oldestDueDate,maxDaysOverdue`.

- [ ] **Step 3: Commit (quando autorizado)**

```bash
git add frontend/src/app/admin/billing/inadimplencia/page.tsx frontend/src/lib/billing-admin-api.ts frontend/src/app/admin/AdminShell.tsx
git commit -m "feat(admin): inadimplência aging panel and CSV export (O8)"
```

---

### Task 6: Checklist go-live GTM-1 + GTM-2 (O1, O2, O7, O9, O10)

**Files:**
- Create: `docs/deployment/gtm-go-live-checklist.md`
- Modify: `docs/implementation/roadmap.md` (link para o checklist na seção GTM)

**Escopo:** documentar ordem operacional já listada no roadmap — sem executar produção neste task (execução = Task 7 com autorização humana).

Checklist deve incluir, nesta ordem:

1. `npx prisma db push` no `DATABASE_URL` de prod (dentro de `backend/`)
2. `scripts/backfill-tenant-integrations.mjs` (sem dry-run) + `grant-tenant-admin.js --tenant=cdl-paulo-afonso <email>`
3. Publicar `firestore.rules` / `firebase/firestore.rules`
4. Env: `DEFAULT_TENANT_ID`, `NEXT_PUBLIC_TENANT_ID`, `NEXT_PUBLIC_API_URL`, Asaas, Resend
5. Redeploy API + frontend
6. `sync:memberships` + `billing:generate` (dry-run depois real)
7. Webhook Asaas billing testado (sandbox → prod)
8. Cron diário: `npm run billing:collections` (PM2/aaPanel)
9. Smoke: charge Pix/boleto → webhook `paid`; `/pagar?t=…`; timeline na fatura; e-mail régua
10. Script demo 15 min (passos de UI)

- [ ] **Step 1: Write `docs/deployment/gtm-go-live-checklist.md`** with checkboxes and exact commands from roadmap/package.json

- [ ] **Step 2: Link from roadmap GTM section**

- [ ] **Step 3: Commit (quando autorizado)**

```bash
git add docs/deployment/gtm-go-live-checklist.md docs/implementation/roadmap.md
git commit -m "docs: GTM go-live checklist for billing and collections"
```

---

### Task 7: Execução operacional piloto (humano + agente assistindo)

**Files:** none (ops)

**Gate:** responsável autoriza cada passo destrutivo (backfill prod, publish rules, redeploy).

- [ ] **Step 1: Percorrer checklist GTM-1** até generate + charge + webhook verdes

- [ ] **Step 2: Percorrer checklist GTM-2** (cron + e-mail + `/pagar` + timeline)

- [ ] **Step 3: Marcar itens §5.1 do mapa-oportunidades como feitos**

- [ ] **Step 4: Atualizar roadmap maturidade** — Mensalidades / Collections → produção

---

## Fora deste plano (próximos planos)

- GTM-3: O12–O14 (caixa UI, contas, conciliação em uso)
- GTM-4: O18 portal F, 2º tenant
- O4 estados triplos completos, O5 reajuste em lote, multa/acréscimo

## Self-review (cobertura da spec)

| Requisito spec | Task |
|----------------|------|
| Fechar mês / generate-charge-webhook | Task 6–7 (código já existe) |
| Prévia O3 | Tasks 1–3 |
| Inadimplência régua e-mail | Tasks 6–7 |
| Painel aging O8 | Tasks 4–5 |
| `/pagar` + timeline | Task 6–7 (já no código) |
| WA best-effort / sem O4 / sem 2º tenant / sem GTM-3 | Explicitamente fora |
