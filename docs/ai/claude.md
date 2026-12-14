# Claude — Guia complementar

Instruções base em **`CLAUDE.md`** (raiz) e **`AGENTS.md`**.

---

## Uso recomendado do Claude Code neste repo

### Bom para

- Auditorias e documentação (`docs/`)
- Refactors planejados com lista de arquivos
- Implementação incremental de módulos novos (associados, billing) em pastas novas
- Revisão de segurança (Firestore rules, webhooks, LGPD)
- Scripts de migração com dry-run

### Evitar sem plano humano

- Mover `frontend/` → `apps/web` de uma vez
- Alterar todas as coleções Firestore para `tenantId`
- Mudar fluxo de inscrição pública em produção
- Limpar histórico Git (`filter-repo`)
- Deploy em aaPanel/Netlify

---

## Contexto técnico rápido

| Tema | Detalhe |
|------|---------|
| Export estático | `output: 'export'` em produção — sem SSR dinâmico |
| Slugs novos | Dependem de rewrite Netlify ou rebuild |
| Inscrições | Preferir `POST /api/public/event-inscription` (Admin SDK) |
| Pagamento | Backend Asaas; webhook valida token se configurado |
| Certificados | Backend gera PDF + Resend |
| Admin | Firebase ID token em `Authorization: Bearer` |

---

## Formato de resposta

- Português quando o responsável usar português
- Citações de código: formato `startLine:endLine:filepath`
- Resumo final com arquivos alterados
- Não expor segredos nem dumps de PII

---

## Fases do prompt mestre

Consultar `docs/implementation/00-auditoria-inicial.md` para ordem. Etapas 0–1 concluídas (documentação). Etapa 2 = este conjunto de docs. Etapa 3 = `.cursor/rules/`.

Não pular etapas sem checklist.

---

## Links internos

- Segurança: `docs/ai/ai-safety.md`
- MCP: `docs/ai/mcp.md`
- Arquitetura: `docs/architecture/overview.md`
- Multi-tenant: `docs/architecture/multitenancy.md`
