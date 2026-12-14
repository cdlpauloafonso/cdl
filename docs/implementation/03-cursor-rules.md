# Etapa 3 — Regras do Cursor

**Data:** 2026-07-04  
**Status:** concluída (alterações locais — **sem commit/push**, aguardando autorização)

---

## 1. Objetivo

Criar regras permanentes em `.cursor/rules/` alinhadas com `AGENTS.md` e o prompt mestre SaaS multi-instituição.

---

## 2. Arquivos criados

| Arquivo | Escopo | alwaysApply |
|---------|--------|-------------|
| `00-product-vision.mdc` | Visão SaaS, CDL primeiro tenant, commit | true |
| `01-architecture.mdc` | Estrutura legado/alvo, arquivos de risco | true |
| `02-multitenancy.mdc` | tenantId, isolamento, slugs | true |
| `03-security-lgpd.mdc` | PII, segredos, produção | true |
| `04-backend.mdc` | Express, auth, handlers | `backend/**/*` |
| `05-frontend.mdc` | Next.js, export, Firestore | `frontend/**/*` |
| `06-database-prisma.mdc` | Prisma + Firestore rules | globs DB |
| `07-payments.mdc` | Asaas, webhooks | globs pagamento |
| `08-integrations-interactions.mdc` | Providers, MCP | globs integração |
| `09-associates-billing.mdc` | Associados, cobrança | globs associados |
| `10-events-certificates.mdc` | Eventos, certificados | globs eventos |
| `11-tests-quality.mdc` | TS, Zod, testes | true |
| `12-deployment.mdc` | Netlify, aaPanel, Firebase | globs deploy |

---

## 3. Arquivos alterados

| Arquivo | Alteração |
|---------|-----------|
| `project-context.mdc` | Corrigida informação errada; aponta para `AGENTS.md` e regra 00; `alwaysApply: false` |

---

## 4. Decisões

1. Regras **00–03 e 11** com `alwaysApply: true` — princípios universais.
2. Regras **04–10 e 12** com `globs` — contexto por área.
3. `project-context.mdc` mantido como ponte (não deletado) para não quebrar referências antigas.
4. Conteúdo alinhado com Etapas 0–2, sem duplicar textos longos — links para `docs/`.

---

## 5. Coerência com AGENTS.md

| Princípio AGENTS.md | Regra Cursor |
|--------------------|--------------|
| tenantId | 02-multitenancy |
| LGPD / PII | 03-security-lgpd |
| Pagamentos no backend | 07-payments |
| Integrações centralizadas | 08-integrations-interactions |
| Associados/billing | 09-associates-billing |
| Eventos/certificados | 10-events-certificates |
| Sem commit sem autorização | 00-product-vision |

---

## 6. O que não foi feito

- Commit ou push
- Etapa 4 (monorepo)
- Remoção física de `project-context.mdc`

---

## 7. Como validar

1. Abrir Cursor → Settings → Rules — listar 13 regras + project-context.
2. Editar arquivo em `backend/` — regras 04, 06, 07 devem contextualizar.
3. Nova conversa: agente deve respeitar "sem commit sem autorização".

---

## 8. Checklist — Etapa 3

- [x] `.cursor/rules/00` … `12` criadas
- [x] Alinhadas com `AGENTS.md`
- [x] `project-context.mdc` corrigida
- [x] Relatório gerado
- [ ] Commit (aguardando autorização)

---

## 9. Próxima etapa

**Etapa 4 — Preparação de monorepo sem quebrar legado**

- Estrutura `apps/`, `packages/` (planejada)
- `docs/architecture/monorepo-migration-plan.md`
- `pnpm-workspace.yaml` (se aplicável)
- **Sem mover** `frontend/` e `backend/` ainda

Aguardar validação humana.
