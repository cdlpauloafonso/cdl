# Relatório de verificação pré-produção — 2026-12-14

**Contexto:** corte comercial GTM (Tasks 1–6) + suite local após reboot inesperado do PC.  
**Objetivo:** evidência antes de commit, push e go-live.  
**Não executado neste relatório:** commit, push, deploy produção, backfills prod (gate humano).

Artefatos brutos: `docs/deployment/_verify-raw/`

---

## 1. Resumo executivo

| Área | Resultado | Evidência |
|------|-----------|-----------|
| Testes unitários billing (O3/O8) | **PASS 6/6** | `billing-tests-post-reboot.txt` · EXIT=0 |
| Typecheck API (`tsc --noEmit`) | **PASS** | EXIT_TSC_API=0 |
| Typecheck frontend | **PASS** | EXIT_TSC_WEB=0 |
| Typecheck `@cdl/core` | **PASS** | EXIT_CORE=0 |
| Build API (`npx tsc`) | **PASS** | `backend-build.txt` EXIT=0 |
| Build frontend (`next build`) | **PASS** | `fe-build-145628.txt` EXIT=0 |
| Validação conciliação offline | **PASS 12/12** | `reconciliation-post-reboot.txt` |
| Smoke HTTP API local | **PASS parcial** | ROOT 200; rotas billing **401** sem token (esperado) |
| Prisma `db push` local | **FAIL** | credenciais Postgres locais inválidas (P1000) |
| Docker Compose completo | **FAIL** | `minio/mc` pull negado; `:5432` já ocupada |
| E2E autenticado (gerar/cobrar/régua) | **NÃO EXECUTADO** | falta token admin + DB Prisma alinhado |
| Go-live produção | **NÃO EXECUTADO** | aguarda autorização |

**Veredito:** código GTM e builds estáticos **aptos para commit**. **Não apto para produção** até checklist go-live + E2E autenticado + `prisma db push` no `DATABASE_URL` de prod.

---

## 2. O que foi verificado (pós-reboot)

### 2.1 Unitários — billing

Comando: `cd backend && npx tsx --test src/modules/billing/*.test.ts`

- `classifyBillingPreview` — 3 testes
- `aggregateAging` — 3 testes  
- Resultado: **6 pass / 0 fail**

### 2.2 Typecheck

| Pacote | Comando | Exit |
|--------|---------|------|
| backend | `npx tsc --noEmit` | 0 |
| frontend | `npx tsc --noEmit --project tsconfig.json` | 0 |
| packages/core | `npx tsc --noEmit -p packages/core/tsconfig.json` | 0 |

### 2.3 Builds

- **API:** `npm run build` (tsc) → OK  
- **Frontend:** `npm run build` (Next 15.5.12) → OK após correção de fonte em `cenariosetendencias2026/layout.tsx` (removido `next/font/google`, que quebrava o loader em rede)

### 2.4 Conciliação (parsers)

`npx tsx scripts/validate-reconciliation.ts` → **12/12**, API local detectada em `:4000`.

### 2.5 Smoke HTTP (API em `npm run dev`)

| Endpoint | Status | Interpretação |
|----------|--------|----------------|
| `GET /` | 200 | API no ar |
| `GET /api/admin/billing/preview` | 401 | Auth obrigatória (OK) |
| `GET /api/admin/billing/aging` | 401 | Auth obrigatória (OK) |
| `GET /api/admin/billing/invoices` | 401 | Auth obrigatória (OK) |
| `GET .../preview?billingPeriod=invalid` | 401 | Auth antes da validação de competência (comportamento atual) |

**Não coberto:** 400 de competência inválida com token admin; 200 com dados reais; charge/webhook/collections.

---

## 3. Bloqueios e riscos para produção

1. **Postgres local** — `prisma db push` falhou (P1000: user/senha inválidos em `localhost:5432`). Porta já estava ocupada por outro processo; Docker `cdl-postgres` não subiu por conflito de bind.  
2. **Compose full** — imagens auxiliares (`minio/mc`) com pull negado; usar `docker compose up -d postgres redis` ou Postgres já instalado com credenciais alinhadas ao `.env`.  
3. **E2E GTM** — precisa login admin Firebase + Asaas sandbox + Resend (e-mail régua).  
4. **Produção** — seguir [gtm-go-live-checklist.md](./gtm-go-live-checklist.md) na ordem; nenhum passo prod foi executado.

---

## 4. Escopo GTM no código (referência)

| Entrega | Status código |
|---------|---------------|
| O3 Prévia competência | `billing-preview.ts` + `GET /preview` + UI faturas |
| O8 Aging / inadimplência | `aging.ts` + `GET /aging` + `/admin/billing/inadimplencia` |
| Checklist go-live | `gtm-go-live-checklist.md` |
| O1/O2/O7/O9/O10 | Já existiam (billing/collections); falta **deploy** |

---

## 5. Próximos passos (ordem sugerida)

1. **Você autoriza commit** do pacote GTM (+ fix fonte CTM 2026) — ou pede commit seletivo.  
2. Smoke autenticado local: token admin → preview 200, aging 200, gerar fatura, charge sandbox.  
3. **Você autoriza push**.  
4. Executar [gtm-go-live-checklist.md](./gtm-go-live-checklist.md) em produção (Task 7) — só com autorização explícita por passo destrutivo.

---

## 6. Comandos para reproduzir

```bash
cd backend && npx tsx --test src/modules/billing/*.test.ts
cd backend && npx tsc --noEmit && npm run build
cd frontend && npx tsc --noEmit --project tsconfig.json && npm run build
cd backend && npx tsx scripts/validate-reconciliation.ts
# API: cd backend && npm run dev
# Smoke sem auth: curl -i http://127.0.0.1:4000/api/admin/billing/preview  # → 401
```

---

*Gerado após recuperação de sessão (reboot). Evidências em `_verify-raw/` com sufixo `post-reboot` / `fe-build-145628`.*
