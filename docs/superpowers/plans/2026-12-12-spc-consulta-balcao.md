# SPC Consulta Balcão Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar no admin da CDL consulta SPC PF/PJ (REST), catálogo com insumos, cobrança avulsa (PIX/dinheiro/cartão), relatório por período e skill de agentes — conforme design aprovado.

**Architecture:** Credenciais + catálogo no Firestore (`integrations/{tenantId}__spc`, coleção de produtos). Consultas e estado de pagamento no Postgres (Prisma). Cliente REST SPC no backend. PIX reutiliza Asaas/Sicoob com `externalReference` `cdl:spc:{id}` e extensão dos webhook dispatchers. Dinheiro grava `CashEntry` via cash-book; cartão só marca pago manual.

**Tech Stack:** Express + Prisma + Firestore Admin, Next.js admin, TypeScript, `node:test` para domínio puro.

**Spec:** `docs/superpowers/specs/2026-12-12-spc-consulta-balcao-design.md`  
**Skill:** `.cursor/skills/spc-brasil-integration/`

## Global Constraints

- Multi-tenant: todo registro com `tenantId`; valores em centavos (integer).
- Não persistir JSON completo da SPC; sem cache CPF/dia.
- Balcão: `origin=balcao`, `billingMode=avulsa`, `associateId=null`; solicitante = consultado.
- `receivedCents >= spcCostCents` exceto cortesia (`0`); cancelada/cortesia cancela PIX aberto.
- Reutilizar PIX existente; sem TEF; sem negativação.
- Segredos WS só backend + `protectSecretForStorage`.
- Commits permitidos na branch de feature durante Subagent-Driven Development; **sem push** sem autorização explícita.
- SPC é **módulo licenciável** por tenant: registrar em `module-registry`, gate com `isTenantIntegrationModuleEnabled(tenantId, 'spc')`, espelhar no **Converge** (`convergegestao.com.br`) para o superadmin licenciar instituições clientes. Produção FE publica pelo Converge — mudanças de módulo/admin precisam chegar lá.

## Review Focus

- Webhook PIX e confirmação manual concorrentes no mesmo `consultationId` → uma única transição para `pago` (idempotente).
- Cortesia/cancelada com charge PIX aberto → charge cancelado no gateway e status final sem receita.
- `pay` com `receivedCents` abaixo do custo (não cortesia) → 400.
- Segunda consulta mesmo documento no mesmo dia → novo protocolo / novo custo (sem reuso).
- Resposta de `GET /consultations/:id` nunca inclui payload completo da SPC.

---

## File map

| Path | Responsibility |
|------|----------------|
| `backend/src/lib/spc/types.ts` | Tipos domínio + request/response resumido |
| `backend/src/lib/spc/payment-rules.ts` | Validação desconto / cortesia |
| `backend/src/lib/spc/summary.ts` | Extrair protocolo/nome do JSON SPC |
| `backend/src/lib/spc/client.ts` | HTTP Basic POST consulta |
| `backend/src/lib/spc/integration-store.ts` | Credenciais Firestore |
| `backend/src/lib/spc/balcony-products-store.ts` | Catálogo Firestore |
| `backend/src/lib/spc/consultations-repository.ts` | CRUD Prisma consultas |
| `backend/src/lib/spc/pix-payment.ts` | Criar/cancelar PIX + marcar pago |
| `backend/src/routes/spc.ts` | Rotas `/api/admin/spc` |
| `backend/prisma/schema.prisma` | Model `SpcConsultation` |
| `backend/src/lib/asaas/webhook-dispatcher.ts` | Rota `cdl:spc:` |
| `backend/src/lib/sicoob/*` | Idem se webhook Sicoob existir |
| `frontend/src/lib/spc-api.ts` | Client HTTP admin |
| `frontend/.../integracoes/.../spc/page.tsx` | Config SPC |
| `frontend/.../admin/consultas-spc/**` | Balcão + relatório |
| `.cursor/skills/spc-brasil-integration/**` | Skill (já criada na aprovação) |
| `backend/src/lib/integrations/module-registry.ts` | Catálogo `spc` + `implemented` |
| `convergegestao.com.br/**` (espelho) | Mesmo módulo + UI platform para instituições |

---

### Task 0: Registrar módulo `spc` (licença por tenant) + espelho Converge

**Files:**
- Modify: `backend/src/lib/integrations/module-registry.ts` — add `spc` em `IntegrationModuleId` + `INTEGRATION_MODULES` (`category: 'ferramentas'`, `implemented: true` quando rotas existirem; na Task 0 pode ficar `implemented: false` até Task 3, ou `true` se preferir liberar catálogo cedo — **Ruling preferido:** `implemented: true` só após rotas mínimas; na Task 0 registrar com `implemented: false`, Task 9/10 marca `true`)
- Modify: `frontend/src/lib/integration-modules-nav.ts` — entrada SPC
- Modify: rotas SPC futuras — gate `isTenantIntegrationModuleEnabled(tenantId, 'spc')` (documentar; aplicar a partir da Task 3)
- Modify (espelho): `../convergegestao.com.br/backend/src/lib/integrations/module-registry.ts` e nav equivalente
- Modify (espelho): platform modules já lê `INTEGRATION_MODULES` — sem UI nova se o catálogo alimentar `/api/platform/.../modules`

**Interfaces:**
- Produces: `IntegrationModuleId` inclui `'spc'`; definição `{ id: 'spc', label: 'SPC Brasil', category: 'ferramentas', description: 'Consulta PF/PJ no balcão (crédito comercial).', implemented: false, firestoreDocId: 'spc' }`
- Superadmin consegue ver o módulo na lista; piloto CDL habilitado por default (sem licença explícita); outros tenants só com `tenantModuleLicenses` enabled

- [ ] **Step 1: Add `spc` ao registry em `cdl` e `convergegestao.com.br`**
- [ ] **Step 2: Nav frontend (ambos repos) com item SPC (pode `implemented: false` até UI)**
- [ ] **Step 3: Smoke** — `GET /api/platform/modules` (ou equivalente) lista `spc`
- [ ] **Step 4: Commit** `feat(spc): register spc integration module for tenant licensing`

---

### Task 1: Domínio puro — regras de pagamento e resumo

**Files:**
- Create: `backend/src/lib/spc/types.ts`
- Create: `backend/src/lib/spc/payment-rules.ts`
- Create: `backend/src/lib/spc/summary.ts`
- Create: `backend/src/lib/spc/payment-rules.test.ts`
- Create: `backend/src/lib/spc/summary.test.ts`
- Modify: `backend/package.json` (script `"test": "node --import tsx --test src/**/*.test.ts"` ou equivalente já usado no repo)

**Interfaces:**
- Produces: `assertReceivableAmount(input: { status: 'pago'|'cortesia'; salePriceCents: number; receivedCents: number; spcCostCents: number }): void` (throws `SPC_AMOUNT_BELOW_COST`)
- Produces: `extractConsultationSummary(spcJson: unknown): { protocol: string; protocolFormatted: string; consumerName: string | null }`
- Produces: types `SpcPaymentStatus`, `SpcPaymentMethod`, `SpcConsumerType`

- [ ] **Step 1: Write failing tests**

`payment-rules.test.ts`: cortesia com 0 OK; pago com received >= cost OK; pago com received < cost lança; desconto abaixo do sale mas >= cost OK.

`summary.test.ts`: fixture mínima com `result.return_object.resultado.protocolo` + nome PF → campos esperados; JSON sem nome → `consumerName: null`.

- [ ] **Step 2: Run tests — expect FAIL**

Run: `cd backend && npm test -- --test-name-pattern="spc"`

- [ ] **Step 3: Implement `payment-rules.ts` e `summary.ts` + `types.ts`**

- [ ] **Step 4: Run tests — expect PASS**

- [ ] **Step 5: Commit** (se autorizado) `feat(spc): domain payment rules and summary extract`

---

### Task 2: Prisma `SpcConsultation` + repository

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/src/lib/spc/consultations-repository.ts`
- Create: `backend/src/lib/spc/consultations-repository.test.ts` (regras de transição em memória / mock prisma se necessário; senão teste de mapeamento puro)

**Interfaces:**
- Produces model fields: `id`, `tenantId`, `origin`, `billingMode`, `productCode`, `productNameSnapshot`, `selectedInsumos` (Json), `consumerType`, `document`, `consumerName`, `protocol`, `protocolFormatted`, `paymentStatus`, `salePriceCents`, `receivedCents`, `paymentMethod`, `spcCostCents`, `spcCalledAt`, `spcSuccess`, `operatorUserId`, `cashEntryId`, `pixExternalId`, `pixIdempotencyKey`, `settlementStatus` (`na`|`pending_manual`|`settled`), timestamps
- Produces: `createConsultation`, `getConsultation`, `listConsultations`, `markPaid`, `markCourtesy`, `markCancelled` (todas tenant-scoped; mark* idempotentes)

- [ ] **Step 1: Add Prisma model + migrate (dev)**

- [ ] **Step 2: Implement repository with status guards** (`pendente` → pago/cortesia/cancelada; não reverter pago)

- [ ] **Step 3: Test guards** — segunda `markPaid` no-op; `markCourtesy` a partir de `pago` falha

- [ ] **Step 4: Commit** (se autorizado) `feat(spc): SpcConsultation prisma model`

---

### Task 3: Integration store + client REST + config/test routes

**Files:**
- Create: `backend/src/lib/spc/integration-store.ts`
- Create: `backend/src/lib/spc/client.ts`
- Create: `backend/src/routes/spc.ts` (esqueleto config)
- Modify: `backend/src/index.ts` — `app.use('/api/admin/spc', ...)`
- Modify: `backend/.env.example` — comentário SPC (sem segredos)

**Interfaces:**
- Produces: `readSpcConfig(tenantId)`, `writeSpcConfig(tenantId, patch)`, public masked DTO
- Produces: `runSpcConsulta(config, body: { codigoProduto, tipoConsumidor, documentoConsumidor, codigoInsumoOpcional: number[] }): Promise<unknown>`
- Routes: `GET/PUT /config`, `POST /config/test` (dispara consulta cobrada; body com produto/documento de teste; avisa custo)

- [ ] **Step 1: Implement store espelhando Asaas (`{tenantId}__spc`, secret crypto)**

- [ ] **Step 2: Implement client Basic Auth + URLs homolog/prod do design**

- [ ] **Step 3: Wire routes com `requireAdminAuth` + `resolveTenantId`**

- [ ] **Step 4: Manual smoke** homolog com credencial de treino (se disponível) ou mock fetch no teste do client

- [ ] **Step 5: Commit** (se autorizado) `feat(spc): config store and REST client`

---

### Task 4: Catálogo balcão (produtos + insumos)

**Files:**
- Create: `backend/src/lib/spc/balcony-products-store.ts`
- Modify: `backend/src/routes/spc.ts` — CRUD `/balcony-products`

**Interfaces:**
- Doc: `{ id, tenantId, productCode, name, consumerTypes, salePriceCents, costCents, optionalInsumos: { codigo, nome, salePriceCents, costCents }[], active }`
- Routes: `GET/POST /balcony-products`, `PATCH /balcony-products/:id`

- [ ] **Step 1: Store Firestore + validação Zod (`costCents` obrigatório, `salePriceCents >= costCents` no cadastro)**

- [ ] **Step 2: Routes + list only `active` option query**

- [ ] **Step 3: Commit** (se autorizado) `feat(spc): balcony product catalog`

---

### Task 5: Executar consulta + persistir resumo

**Files:**
- Modify: `backend/src/routes/spc.ts` — `POST /consultations`, `GET /consultations`, `GET /consultations/:id`
- Modify: `backend/src/lib/spc/consultations-repository.ts` se preciso

**Interfaces:**
- `POST /consultations` body: `{ productId, consumerType, document, selectedInsumoCodigos: number[] }`
- Response: `{ consultation: SpcConsultationSummary, result: unknown }` — `result` **somente** aqui
- `GET :id` → sem `result`

- [ ] **Step 1: Calcular sale/cost snapshots (produto + insumos); chamar client; extract summary; persist `pendente`**

- [ ] **Step 2: Teste** — GET não devolve payload; POST com mesmo document duas vezes cria dois IDs

- [ ] **Step 3: Commit** (se autorizado) `feat(spc): execute consultation endpoint`

---

### Task 6: Pay / cortesia / cancel + caixa dinheiro

**Files:**
- Modify: `backend/src/routes/spc.ts`
- Modify: `backend/src/lib/spc/pix-payment.ts` (stubs cancel)
- Use: `createCashEntry` de `modules/finance/cash-book-repository.ts`

**Interfaces:**
- `POST /:id/pay` `{ method: 'dinheiro'|'cartao_maquina'|'pix', receivedCents }` — pix aqui = fallback manual
- `POST /:id/courtesy`, `POST /:id/cancel`
- Dinheiro: `CashEntry` `tipo=entrada`, `metodo_pagamento=dinheiro`, descrição com protocolo; `cashEntryId` na consultation
- Cartão: `settlementStatus=pending_manual`, sem CashEntry

- [ ] **Step 1: Implement pay com `assertReceivableAmount`**

- [ ] **Step 2: Courtesy/cancel chamam cancel PIX se `pixExternalId` set**

- [ ] **Step 3: Tests** amount below cost; dinheiro cria entry idempotente

- [ ] **Step 4: Commit** (se autorizado) `feat(spc): payment and cash entry`

---

### Task 7: PIX create + webhooks

**Files:**
- Create: `backend/src/lib/spc/pix-payment.ts`
- Modify: `backend/src/lib/asaas/webhook-dispatcher.ts`
- Modify: Sicoob webhook path se aplicável
- Modify: `backend/src/routes/spc.ts` — `POST /:id/pix`

**Interfaces:**
- `createSpcPixCharge(tenantId, consultationId): { qr / copyPaste, externalId }`
- `externalReference = \`cdl:spc:${consultationId}\``
- `parseSpcExternalReference(ref): consultationId | null`
- Dispatcher: se spc ref → `markPaid` method pix (idempotent)

- [ ] **Step 1: Implement create via provider default do tenant (mesma resolução billing)**

- [ ] **Step 2: Extend Asaas dispatcher; espelhar Sicoob se houver handler central**

- [ ] **Step 3: Test parse ref + dispatcher branch com payload mínimo**

- [ ] **Step 4: Commit** (se autorizado) `feat(spc): pix charge and webhook settle`

---

### Task 8: Relatório por período

**Files:**
- Modify: `backend/src/routes/spc.ts` — `GET /reports/consultations?from&to&productCode&paymentStatus&operatorUserId&paymentMethod`
- Modify: `consultations-repository.ts` — aggregate

**Interfaces:**
- Response: `{ items: SpcConsultationSummary[], totals: { count, receivedCentsSum, spcCostCentsSum, byStatus: Record<...> } }`

- [ ] **Step 1: Query + totals**

- [ ] **Step 2: Commit** (se autorizado) `feat(spc): consultations report`

---

### Task 9: Frontend — API client, config, catálogo

**Files:**
- Create: `frontend/src/lib/spc-api.ts`
- Create: `frontend/src/app/admin/configuracoes/integracoes/ferramentas/spc/page.tsx` (ou pasta `consultas` sob ferramentas)
- Modify: `frontend/src/lib/integration-modules-nav.ts` — item SPC `implemented: true`
- Create: página catálogo (mesma área ou subrota)

- [ ] **Step 1: spc-api espelhando asaas-api patterns**

- [ ] **Step 2: UI config (env, user/pass masked, test com aviso de custo)**

- [ ] **Step 3: UI catálogo produtos/insumos/preços**

- [ ] **Step 4: Commit** (se autorizado) `feat(spc): admin config and catalog UI`

---

### Task 10: Frontend — balcão, pagamento, relatório + nav

**Files:**
- Create: `frontend/src/app/admin/consultas-spc/page.tsx` (nova consulta + resultado sessão)
- Create: `frontend/src/app/admin/consultas-spc/historico/page.tsx`
- Create: `frontend/src/app/admin/consultas-spc/relatorio/page.tsx`
- Modify: `frontend/src/app/admin/AdminShell.tsx` (ou nav builder) — menu Consultas SPC
- Modify: `AGENTS.md` — link skill/spec (se ainda faltando)

**Interfaces:**
- Fluxo: produto → insumos → F/J → documento → consultar → painel resultado (state React) → ações pagar/PIX/cortesia/cancelar
- Relatório: filtros + totais

- [ ] **Step 1: Página consulta + histórico resumo**

- [ ] **Step 2: Relatório**

- [ ] **Step 3: Nav admin**

- [ ] **Step 4: Commit** (se autorizado) `feat(spc): balcony consult UI and report`

---

## Spec coverage check

| Spec item | Task |
|-----------|------|
| REST consulta PF/PJ | 3, 5 |
| Catálogo + insumos na hora | 4, 5, 10 |
| Consulta antes / pay depois | 5, 6 |
| PIX webhook + manual + cancel | 6, 7 |
| Dinheiro CashEntry / cartão pending | 6 |
| Sem JSON persistido / sem cache dia | 5 |
| Desconto ≥ custo / cortesia | 1, 6 |
| Teste cobrado | 3, 9 |
| Relatório | 8, 10 |
| Skill agentes | feita na aprovação + Task 10 AGENTS |
| Módulo licenciável + Converge | Task 0 (+ gate nas Tasks 3+) |
| Negativação / portal | out of scope |

## Execution handoff

Após revisão deste plano pelo responsável: escolher **Subagent-driven** ou **Native** antes de implementar código de produto.
