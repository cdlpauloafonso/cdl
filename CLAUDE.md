# CLAUDE.md — Instruções para Claude Code

Leia **`AGENTS.md`** antes de qualquer edição neste repositório.

---

## Contexto

Projeto em evolução para **plataforma SaaS multi-instituição**. CDL Paulo Afonso = primeiro tenant. Stack: Next.js 15 + Express + Firestore + Prisma/Postgres.

---

## Regras de comportamento

1. **Não faça comandos destrutivos** (`rm -rf` amplo, `git reset --hard`, `push --force`) sem confirmação explícita.
2. **Não altere produção** (Netlify, aaPanel, Firebase Console, DNS).
3. **Não mova arquitetura** (monorepo, pastas) sem plano em `docs/architecture/`.
4. **Não commit nem push** sem o responsável pedir e autorizar.
5. **Não imprima valores de segredos** — apenas nomes de variáveis e tipos de risco.
6. **Não apague funcionalidades** sem substituição documentada.

---

## Antes de editar

- [ ] Li `AGENTS.md`
- [ ] Identifiquei se a mudança afeta legado em produção
- [ ] Listei arquivos que pretendo alterar
- [ ] Verifiquei `docs/implementation/` para etapa atual
- [ ] Segredos fora do commit (`docs/security/secrets-policy.md`)

---

## Padrões de código

- TypeScript em código novo
- Validação com Zod (ou equivalente) em rotas novas
- Regra de negócio no **service/backend**, não no frontend — exceto leituras públicas não sensíveis
- Imports no topo do arquivo (sem inline imports)
- Switch exaustivo em unions TypeScript
- Diff mínimo — não refatorar além do pedido

---

## Estrutura atual (não assumir monorepo `apps/` ainda)

```
frontend/src/     # Next.js App Router
backend/src/      # Express routes + lib
firestore.rules   # Publicar junto com firebase/firestore.rules
```

---

## Autenticação

- Admin Firebase: `requireAdminAuth` em rotas sensíveis do backend
- CMS legado: `authMiddleware` + JWT — rotas `/api/pages`, `/api/news`, etc.
- Não misturar os dois no mesmo fluxo sem documentar

---

## Integrações

- Asaas: `backend/src/routes/asaas.ts` — pagamentos, webhook
- Resend: `backend/src/routes/resend-integration.ts` — certificados
- Credenciais também em Firestore `integrations/{id}` — **bloqueado para cliente**

---

## Ao finalizar uma tarefa

Sempre gerar resumo com:

1. O que foi feito e por quê
2. **Arquivos criados**
3. **Arquivos alterados**
4. Riscos ou pendências
5. Como testar (se aplicável)
6. Lembrete se há alterações locais **sem commit** (se o humano não pediu commit)

Responder em **português** quando o responsável comunicar em português.

---

## Documentação relacionada

| Arquivo | Uso |
|---------|-----|
| `docs/ai/claude.md` | Detalhes para Claude |
| `docs/ai/cursor.md` | Detalhes para Cursor |
| `docs/ai/mcp.md` | MCPs permitidos e proibidos |
| `docs/ai/ai-safety.md` | LGPD, segredos, produção |
| `docs/architecture/overview.md` | Arquitetura atual e alvo |
