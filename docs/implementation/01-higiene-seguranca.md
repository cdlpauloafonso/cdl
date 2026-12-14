# Etapa 1 — Higiene do repositório e segurança básica

**Data:** 2026-07-04  
**Status:** concluída (alterações locais — **sem commit/push**, aguardando autorização)

---

## 1. Objetivo da etapa

Impedir vazamento de segredos, builds e dados pessoais no repositório; estabelecer política documentada de variáveis de ambiente.

---

## 2. O que foi analisado

- `.gitignore` existente (apenas na raiz, incompleto)
- Arquivos `.env*` versionados vs locais
- `scripts/associados-import.json` com dados pessoais no Git
- Lacunas apontadas na Etapa 0 (`00-auditoria-inicial.md`)

---

## 3. Arquivos criados

| Arquivo | Descrição |
|---------|-----------|
| `frontend/.gitignore` | Regras específicas do Next.js |
| `backend/.gitignore` | Regras específicas da API |
| `.env.example` | Índice na raiz apontando para apps |
| `scripts/associados-import.example.json` | Amostra anonimizada de importação |
| `docs/security/secrets-policy.md` | Política de segredos e rotação |
| `docs/implementation/01-higiene-seguranca.md` | Este relatório |

---

## 4. Arquivos alterados

| Arquivo | Alteração |
|---------|-----------|
| `.gitignore` (raiz) | Padrões ampliados: `.env.*`, chaves, logs, coverage, dumps de importação |
| `frontend/.env.example` | `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_MOBILE_WEBVIEW_TOKEN`, comentários |

---

## 5. Removido do versionamento Git (mantido no disco)

| Arquivo | Motivo |
|---------|--------|
| `scripts/associados-import.json` | Dados pessoais de associados (CNPJ, telefone, e-mail, endereço) — risco LGPD |

**Comando executado:** `git rm --cached scripts/associados-import.json`  
O arquivo **permanece localmente** para uso de importação; passa a ser ignorado pelo `.gitignore`.

---

## 6. Decisões tomadas

1. **Não apagar** `scripts/associados-import.json` do disco — apenas tirar do Git.
2. **Manter** `backend/.env.example`, `.env.production.example`, `.env_api.example` — já adequados; não duplicar conteúdo sensível.
3. **Criar** `.gitignore` em `frontend/` e `backend/` além da raiz, conforme prompt mestre.
4. **Não alterar** `backend/prisma/migrations/` no `.gitignore` (já ignorado) — pendência de versionar migrações fica para etapa futura.
5. **Não commitar** nesta etapa — conforme instrução do responsável.

---

## 7. Riscos encontrados (tratados nesta etapa)

| Risco | Tratamento |
|-------|------------|
| Dump de associados no Git | Removido do índice + `.gitignore` |
| `.env` real no repo | Já ignorado; regras reforçadas |
| Falta de política documentada | `docs/security/secrets-policy.md` |

---

## 8. Riscos pendentes (fora do escopo da Etapa 1)

| ID | Risco | Etapa sugerida |
|----|-------|----------------|
| C1 | Inscrições listáveis publicamente no Firestore | Correção operacional + regras |
| C3 | Webhook Asaas sem token obrigatório | Patch backend |
| C4 | Lógica crítica em `firestore.ts` | Etapas 9–10 |
| C5 | Sem multi-tenancy | Etapa 6 |
| — | Histórico Git ainda contém `associados-import.json` em commits antigos | Avaliar `git filter-repo` ou aceitar rotação se repo foi público |
| — | Migrações Prisma não versionadas | Etapa 4/6 |

> **Nota:** remover do índice não apaga o histórico Git. Se o repositório foi público, considerar dados do JSON como potencialmente expostos e avaliar limpeza de histórico com o responsável.

---

## 9. O que não foi feito

- Commit ou push
- Alteração de regras Firestore
- Alteração de código de produção
- Limpeza de histórico Git (`filter-repo`)
- Instalação de dependências
- Configuração de CI/CD

---

## 10. Como testar

```bash
cd cdl

# 1. Arquivo sensível deve estar ignorado
git check-ignore -v scripts/associados-import.json
# Esperado: linha do .gitignore

# 2. .env locais ignorados
git check-ignore -v backend/.env frontend/.env.local

# 3. Status não deve listar associados-import.json como untracked problemático
git status

# 4. Example versionado
git ls-files scripts/
# Esperado: associados-import.example.json (após commit futuro)
```

---

## 11. Checklist de conclusão — Etapa 1

- [x] `.gitignore` atualizado na raiz
- [x] `.gitignore` criado em `frontend/` e `backend/`
- [x] `.env.example` na raiz + `frontend/.env.example` revisado
- [x] `backend/.env.example` já existia (mantido)
- [x] Segredo/dump real removido do versionamento (`associados-import.json`)
- [x] Amostra anonimizada criada (`associados-import.example.json`)
- [x] Política de segredos documentada
- [x] Relatório da etapa gerado
- [ ] Commit das alterações (aguardando autorização)

---

## 12. Próxima etapa recomendada

**Etapa 2 — Documentação base para IA, Cursor e Claude**

Criar:

- `AGENTS.md`
- `CLAUDE.md`
- `docs/ai/cursor.md`, `docs/ai/claude.md`, `docs/ai/mcp.md`, `docs/ai/ai-safety.md`
- `docs/architecture/product-vision.md`, `overview.md`, `multitenancy.md`, `modules.md`, `integrations.md`

Aguardar validação humana antes de executar.
