# Etapa 4 — Preparação de monorepo (sem quebrar legado)

**Data:** 2026-07-04  
**Status:** concluída (alterações locais — **sem commit/push**, aguardando autorização)

---

## 1. Objetivo

Preparar estrutura futura de monorepo mantendo `frontend/` e `backend/` funcionando em produção.

---

## 2. O que foi criado

### Tooling na raiz

| Arquivo | Função |
|---------|--------|
| `package.json` | Scripts `dev:web`, `dev:api`, `build:*`, `typecheck:*` |
| `pnpm-workspace.yaml` | Workspaces: `frontend`, `backend`, `apps/*`, `packages/*` |
| `tsconfig.base.json` | Base TS compartilhada (futuro extends) |
| `.editorconfig` | Estilo consistente |
| `.prettierrc` | Formatação padrão |
| `eslint.config.js` | Stub — lint unificado na Etapa 13 |

### `apps/` (placeholders)

| Pasta | Nome npm | Status |
|-------|----------|--------|
| `apps/web` | `@cdl/web` | README — futuro `frontend/` |
| `apps/api` | `@cdl/api` | README — futuro `backend/` |
| `apps/worker` | `@cdl/worker` | README — filas/jobs futuro |

### `packages/` (placeholders)

| Pasta | Nome npm |
|-------|----------|
| `packages/config` | `@cdl/config` |
| `packages/database` | `@cdl/database` |
| `packages/ui` | `@cdl/ui` |
| `packages/core` | `@cdl/core` |
| `packages/integrations` | `@cdl/integrations` |
| `packages/email-templates` | `@cdl/email-templates` |
| `packages/pdf-templates` | `@cdl/pdf-templates` |

### Outros

| Arquivo | Função |
|---------|--------|
| `docker/README.md` | Placeholder Etapa 5 |
| `docs/architecture/monorepo-migration-plan.md` | Plano completo de migração |

---

## 3. O que NÃO foi alterado

- `frontend/` — intacto (Netlify)
- `backend/` — intacto (aaPanel)
- `netlify.toml` — `base = "frontend"` inalterado
- `backend/scripts/deploy.sh` — paths inalterados
- Imports em código de produção
- `tsconfig.json` de frontend/backend (sem extends ainda)

---

## 4. Decisões

1. **npm continua** no deploy; pnpm preparado via workspace para transição futura.
2. Placeholders com `package.json` `private` e versão `0.0.0` para o workspace reconhecer pacotes.
3. Scripts raiz usam `npm run --prefix` — compatível Windows/Linux sem pnpm instalado.
4. ESLint raiz é stub para não conflitar com `eslint-config-next`.

---

## 5. Como usar agora

```bash
# Na raiz cdl/
npm run dev:web    # terminal 1 — frontend :3000
npm run dev:api    # terminal 2 — backend :4000
npm run build      # build api + web (local)
npm run typecheck  # tsc backend + frontend
```

Deploy produção: **sem mudança** — continuar `frontend/` e `backend/` como hoje.

---

## 6. Riscos / pendências

| Item | Nota |
|------|------|
| `pnpm install` na raiz | Pode resolver workspaces vazios — testar antes de adotar |
| Placeholders no Git | Aumentam arquivos; necessários para plano claro |
| Etapas 1–3 ainda sem commit | Acumulado local |

---

## 7. Checklist — Etapa 4

- [x] Estrutura `apps/`, `packages/`, `docker/`
- [x] `pnpm-workspace.yaml`
- [x] `package.json` raiz com scripts
- [x] `tsconfig.base.json`, `.editorconfig`, `.prettierrc`, `eslint.config.js`
- [x] `monorepo-migration-plan.md`
- [x] Legado não movido
- [x] Deploy não alterado
- [ ] Commit (aguardando autorização)

---

## 8. Próxima etapa

**Etapa 5 — Docker e ambiente local**

- `docker-compose.yml` (Postgres, Redis, Mailpit, MinIO)
- `docker/README.md` (expandir)
- `docs/deployment/local-development.md`

Aguardar validação humana.
