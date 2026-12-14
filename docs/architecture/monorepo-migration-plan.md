# Plano de migração para monorepo

**Versão:** 1.0  
**Data:** 2026-07-04  
**Status:** estrutura preparada — **legado intacto** em `frontend/` e `backend/`

---

## 1. Objetivo

Evoluir de monorepo informal (`frontend/` + `backend/` com npm separado) para layout padrão:

```
apps/web      ← frontend/
apps/api      ← backend/
apps/worker   ← novo (filas, cobrança)
packages/*    ← código compartilhado
```

**Sem quebrar** deploy Netlify, aaPanel, Firestore ou URLs públicas da CDL.

---

## 2. Estrutura atual vs alvo

### Atual (produção)

```
cdl/
├── frontend/          # Next.js 15 — Netlify (base directory)
├── backend/           # Express — aaPanel PM2
├── firebase/
├── firestore.rules
├── scripts/
├── netlify.toml       # base = frontend
└── package-lock.json  # por app (frontend, backend)
```

### Alvo (fases)

```
cdl/
├── apps/
│   ├── web/           # Next.js (após migração)
│   ├── api/           # Express (após migração)
│   └── worker/        # BullMQ / jobs
├── packages/
│   ├── config/
│   ├── database/      # Prisma
│   ├── core/
│   ├── ui/
│   ├── integrations/
│   ├── email-templates/
│   └── pdf-templates/
├── frontend/          # REMOVER só na fase final
├── backend/           # REMOVER só na fase final
├── pnpm-workspace.yaml
├── package.json       # scripts raiz
└── tsconfig.base.json
```

### Já criado na Etapa 4

- Pastas `apps/*` e `packages/*` com **placeholders** (`package.json` + README)
- `pnpm-workspace.yaml` inclui `frontend`, `backend`, `apps/*`, `packages/*`
- `package.json` raiz com scripts `dev:web`, `dev:api`, `build:*`
- `tsconfig.base.json`, `.editorconfig`, `.prettierrc`, `eslint.config.js` (stub)
- `docker/README.md` (compose na Etapa 5)

---

## 3. Gerenciador de pacotes

| Fase | Ferramenta | Notas |
|------|------------|-------|
| **Agora** | **npm** por app | Deploy e CI existentes usam `npm ci` em `frontend/` e `backend/` |
| **Transição** | npm na raiz + `npm run * --prefix` | Scripts em `package.json` raiz |
| **Alvo** | **pnpm** + workspace | `corepack enable && pnpm install` na raiz |

**Não migrar para pnpm em produção** até CI e deploy validados.

---

## 4. O que NÃO mover nesta fase

- `frontend/` → `apps/web` ❌
- `backend/` → `apps/api` ❌
- Alterar `netlify.toml` base directory ❌
- Alterar `backend/scripts/deploy.sh` paths ❌
- Imports em massa `@cdl/core` ❌
- Unificar `node_modules` na raiz ❌

---

## 5. Riscos da migração

| Risco | Impacto | Mitigação |
|-------|---------|-----------|
| Netlify build quebra | Site fora do ar | Manter `frontend/` até redirect de base |
| aaPanel path fixo | API fora | Symlink ou atualizar deploy script em passo dedicado |
| Paths relativos uploads/assets | 404 arquivos | Mapear `backend/assets`, `UPLOAD_DIR` |
| Duplo `node_modules` | Confusão de versões | Lockfile único só após pnpm |
| `firestore.ts` gigante | Difícil extrair `@cdl/core` | Extrair por domínio, não por pasta |
| Prisma migrations ignoradas | Drift DB | Versionar migrations antes de `packages/database` |

---

## 6. Estratégia de compatibilidade

### Strangler Fig por camadas

1. **Pacotes vazios** — estrutura sem código (✅ Etapa 4)
2. **Extrair tipos/utils** — `@cdl/core` sem mover apps
3. **Extrair integrações** — `@cdl/integrations` consumido por `backend/`
4. **Extrair UI** — componentes para `@cdl/ui`, import via path alias
5. **Copiar/symlink apps** — `apps/web` espelha `frontend` (branch de teste)
6. **Switch deploy** — Netlify aponta `apps/web`
7. **Remover** `frontend/` e `backend/` antigos

Cada passo: deploy de staging + checklist CDL piloto.

---

## 7. Ordem de migração recomendada

### Fase 4a — Tooling (concluída parcialmente)

- [x] `package.json` raiz
- [x] `pnpm-workspace.yaml`
- [x] `tsconfig.base.json`
- [x] `.editorconfig`, `.prettierrc`
- [ ] CI usa scripts raiz (Etapa 13)

### Fase 4b — Extração sem mover apps

| Ordem | Pacote | Origem | Consumidor |
|-------|--------|--------|------------|
| 1 | `@cdl/core` | tipos CPF/CNPJ, erros de inscrição | backend, frontend |
| 2 | `@cdl/integrations` | `lib/asaas`, Resend | backend |
| 3 | `@cdl/email-templates` | certificate email | backend |
| 4 | `@cdl/pdf-templates` | build-pdf | backend |
| 5 | `@cdl/database` | prisma schema | backend |
| 6 | `@cdl/ui` | componentes admin | apps/web |

### Fase 4c — Worker

- Criar `apps/worker` com Redis (Etapa 5 Docker)
- Mover processamento de webhook pesado e envio em lote

### Fase 4d — Mover apps

1. `git mv backend apps/api` em branch dedicada
2. Atualizar `deploy.sh`, PM2 `cwd`, Nginx (se necessário)
3. Testar API produção em staging
4. `git mv frontend apps/web`
5. Atualizar `netlify.toml`: `base = "apps/web"`
6. Período de **dual path**: manter symlinks `frontend` → `apps/web` por 1 release (opcional)

### Fase 4e — Limpeza

- Remover pastas legadas
- Documentar breaking changes (nenhum para usuário final)

---

## 8. Ajustes de deploy por ambiente

### Netlify (frontend)

**Hoje:**

```toml
[build]
  base = "frontend"
  command = "npm run build"
  publish = "out"
```

**Futuro:**

```toml
[build]
  base = "apps/web"
  command = "pnpm run build"  # ou npm
  publish = "out"
```

Variáveis `NEXT_PUBLIC_*` inalteradas.

### aaPanel (backend)

**Hoje:** clone em `.../cdl/backend`, `npm ci`, `npm run build`, PM2 `dist/index.js`

**Futuro:**

- Path `apps/api` ou variável `APP_DIR` no `deploy.sh`
- `FIREBASE_SERVICE_ACCOUNT_JSON`, `.env` permanecem no servidor

### Firebase / Firestore

Sem mudança de path no repo: `firebase/` e `firestore.rules` na raiz.

---

## 9. TypeScript

### Hoje

- `frontend/tsconfig.json` — `moduleResolution: bundler`, paths `@/*`
- `backend/tsconfig.json` — `NodeNext`, `outDir: dist`

### Transição

```json
// frontend/tsconfig.json (futuro)
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { ...específico Next }
}
```

### Pacotes

Cada `packages/*/tsconfig.json` extends base + `composite` para project references (opcional, Etapa 13).

---

## 10. Mapeamento de módulos → pastas alvo

| Módulo | Legado | Alvo |
|--------|--------|------|
| CMS | `frontend` + `backend/routes/pages` | `apps/web` + `packages/database` |
| Eventos | `firestore.ts` | `packages/core` + `apps/api/modules/events` |
| Pagamentos | `backend/lib/asaas` | `packages/integrations/providers/asaas` |
| Certificados | `certificate-email/*` | `packages/pdf-templates` + `email-templates` |
| Associados | Firestore client | `apps/api/modules/associates` |
| Worker | — | `apps/worker` |

---

## 11. Critérios de pronto por fase

### Fase 4 (esta etapa) — ✅

- Estrutura de pastas criada
- Plano documentado
- Legado funciona sem alteração
- Nenhum import quebrado

### Fase 4b — extração

- Pacote publicado no workspace com teste unitário mínimo
- Backend importa `@cdl/integrations` sem duplicar código
- Deploy CDL inalterado

### Fase 4d — mover apps

- Staging Netlify + API ok
- Checklist: inscrição, pagamento sandbox, certificado, admin login
- Rollback documentado (reverter base directory)

---

## 12. Rollback

Se migração de path falhar:

1. Reverter `netlify.toml` para `base = "frontend"`
2. Reverter `deploy.sh` para `backend/`
3. PM2 restart com `cwd` anterior
4. Não deletar pastas legadas até 1 semana estável

---

## 13. Próximas etapas relacionadas

| Etapa | Relação |
|-------|---------|
| 5 Docker | `docker-compose.yml`, Postgres/Redis para `packages/database` e worker |
| 6 Multi-tenant | `packages/database` — modelos Institution/Tenant |
| 7 Integrações | implementar `packages/integrations` |
| 13 CI/CD | `pnpm install`, `turbo` opcional, lint unificado |

---

## 14. Referências

- `AGENTS.md`
- `docs/architecture/overview.md`
- `docs/implementation/04-monorepo-preparacao.md`
- `.cursor/rules/01-architecture.mdc`
