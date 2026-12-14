# Relatório de verificação pré-produção — GTM Comercial

**Data:** 2026-12-14  
**Escopo:** corte GTM-1/GTM-2 (mensalidades + inadimplência) + sanidade do monorepo  
**Plano:** [../superpowers/plans/2026-12-12-gtm-comercial.md](../superpowers/plans/2026-12-12-gtm-comercial.md)  
**Checklist go-live:** [gtm-go-live-checklist.md](./gtm-go-live-checklist.md)  
**Artefatos brutos:** `_verify-raw/` (logs locais; não versionar se contiverem segredos)

---

## Veredito

| Área | Resultado | Bloqueia commit? | Bloqueia produção? |
|------|-----------|------------------|--------------------|
| Testes unitários billing (O3/O8) | **PASS 6/6** | Não | Não |
| Typecheck API (`tsc`) | **PASS** | Não | Não |
| Typecheck frontend | **PASS** | Não | Não |
| Typecheck `@cdl/core` | **PASS** | Não | Não |
| Build API (`tsc` emit) | **PASS** | Não | Não |
| Parsers conciliação | **PASS 10/10** | Não | Não |
| Smoke HTTP API local | **PARCIAL** (auth 401 OK; `/pagar` 500 sem Firebase Admin) | Não | **Sim** para GTM-2 completo |
| Prisma `db push` local | **FAIL** (credenciais DB localhost inválidas) | Não | **Sim** até alinhar `DATABASE_URL` |
| Docker Compose completo | **FAIL** (imagem `minio/mc` pull negado; 5432 ocupada) | Não | Não (prod não usa esse compose) |
| Build frontend `next build` | **PASS** (EXIT=0; 132 páginas; avisos `ECONNREFUSED` em SSG sem API) | Não | Não (avisos SSG aceitáveis se páginas públicas toleram API down) |

**Conclusão:** verificação de código local **verde** (unitário + typecheck + builds). **Ainda não liberar produção** até: (1) `DATABASE_URL`/Prisma de prod alinhados, (2) Firebase Admin + Asaas/Resend, (3) smoke autenticado, (4) checklist go-live (Task 7).

**Commit / push / produção:** aguardando autorização explícita após este relatório.

---

## 1. Comandos executados e evidência

### 1.1 Billing unit tests

```text
cd backend && npx tsx --test src/modules/billing/*.test.ts
→ tests 6 · pass 6 · fail 0 · EXIT=0
```

Cobertura: `classifyBillingPreview` (not_invoiced / open / paid / cancelled→other) · `aggregateAging` (soma, ignora cancelled, vazio).

### 1.2 Typecheck

```text
cd backend && npx tsc --noEmit          → EXIT=0
cd frontend && npx tsc --noEmit         → EXIT=0
npx tsc --noEmit -p packages/core/... → EXIT=0
cd backend && npm run build (tsc)     → EXIT=0
```

### 1.3 Conciliação (offline)

```text
cd backend && npx tsx scripts/validate-reconciliation.ts
→ Passou: 10 · Falhou: 0 · EXIT=0
⚠ API E2E pulada (backend não estava no ar no momento daquele script)
```

### 1.4 Build frontend

```text
cd frontend && npm run build
→ ✓ Compiled successfully · ✓ Generating static pages (132/132) · EXIT=0
→ Rotas GTM no output: /admin/billing/invoices, /admin/billing/inadimplencia, /pagar
→ Avisos: TypeError fetch ECONNREFUSED durante SSG (API não estava no ar)
```

Fix aplicado nesta sessão: `cenariosetendencias2026/layout.tsx` sem `next/font/google`.

### 1.5 Smoke HTTP (API `npm run dev` em :4000)

| Request | Status | Interpretação |
|---------|--------|---------------|
| `GET /` | **200** | API no ar |
| `GET /api/admin/billing/preview` | **401** | Auth obrigatória (esperado) |
| `GET /api/admin/billing/preview?billingPeriod=bad` | **401** | Auth antes da validação de competência |
| `GET /api/admin/billing/aging` | **401** | Auth obrigatória |
| `GET /api/admin/billing/invoices` | **401** | Auth obrigatória |
| `POST /api/admin/billing/jobs/generate-invoices` | **401** | Auth obrigatória |
| `GET /api/public/billing/pay/invalid-token` | **500** | Firebase Admin não configurado no `.env` local |

Rotas GTM presentes no código: `router.get('/preview')`, `router.get('/aging')` = true.

### 1.6 Infra local

| Item | Achado |
|------|--------|
| Docker Engine | Subiu após start do Desktop |
| `docker compose up` (full) | Falhou: `pull access denied for minio/mc` |
| `docker compose up postgres redis` | Redis OK; Postgres falhou: **porta 5432 já alocada** |
| Processo em :5432 | Já havia Postgres (não o container `cdl` com user/senha do compose) |
| `npx prisma db push` | **P1000** Authentication failed para user em `localhost:5432` / DB `cdl_paulo_afonso` |
| `backend/.env` / `frontend/.env.local` | Presentes |
| Resend / ComunicaChat no boot API | Sem credenciais (sandbox / none) — esperado em local incompleto |

---

## 2. Correção aplicada durante a verificação

**Build frontend** falhava em `src/app/cenariosetendencias2026/layout.tsx` (`next/font/google` → `Cannot read properties of null`).  
**Ação:** removida dependência de Google Fonts no build; stacks de sistema com CSS variables `--font-ctm-*`.  
**Motivo:** desbloquear `next build` / CI sem rede Google.

---

## 3. Gaps que ainda impedem “produção GTM”

1. **Credenciais Postgres** alinhadas ao schema Prisma (local e prod) + `prisma db push` em prod.  
2. **Firebase Admin** no backend (necessário para `/pagar`, collections, associados).  
3. **Asaas webhook billing** + **Resend** para régua e-mail.  
4. **Cron** `billing:collections`.  
5. **Smoke autenticado** (token admin): prévia O3, aging O8, generate, charge, webhook — não executável sem sessão Firebase + DB válido.  
6. Task 7 do plano (checklist operacional) ainda **não executada** em produção.  
7. Durante SSG do frontend houve `fetch failed ECONNREFUSED` (API local down) — páginas geraram mesmo assim; em CI/Netlify garantir envs ou tolerância.

---

## 4. Inventário GTM no código (estático)

| Capacidade | Backend | Frontend |
|------------|---------|----------|
| Prévia competência O3 | `GET /api/admin/billing/preview` | card em `/admin/billing/invoices` |
| Aging O8 | `GET /api/admin/billing/aging` | `/admin/billing/inadimplencia` + CSV |
| Generate / charge / collections | rotas já existentes | botões na UI de faturas |
| Nav | — | AdminShell: Inadimplência |

---

## 5. Próximos passos recomendados (ordem)

1. Confirmar build frontend verde neste relatório (re-run se necessário).  
2. Corrigir `DATABASE_URL` local (ou usar Postgres Docker em outra porta) e repetir smoke autenticado.  
3. Autorizar **commit** do pacote GTM (+ fix CTM fonts).  
4. Autorizar **push**.  
5. Executar [gtm-go-live-checklist.md](./gtm-go-live-checklist.md) em produção (Task 7).

---

## 6. O que este relatório **não** prova

- Pagamento real Asaas/Sicoob em sandbox/prod  
- Webhook idempotente ponta a ponta  
- Envio real de e-mail da régua  
- Isolamento multi-tenant com segundo tenant  
- Performance sob carga  
