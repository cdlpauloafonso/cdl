# Cursor — Guia para agentes no IDE

Este projeto usa **Cursor** com regras em `.cursor/rules/` (a expandir na Etapa 3).

---

## Antes de cada sessão

1. Ler `AGENTS.md` na raiz.
2. Verificar etapa atual em `docs/implementation/`.
3. Não assumir que o monorepo `apps/web` já existe — hoje é `frontend/` + `backend/`.

---

## Comportamento esperado do agente

| Faça | Não faça |
|------|----------|
| Mudanças pequenas e rastreáveis | Refatorar o projeto inteiro de uma vez |
| Listar arquivos antes de editar em massa | Commit/push sem autorização |
| Preservar rotas e URLs públicas | Remover `firestore.ts` sem plano de extração |
| Usar ferramentas para investigar | Adivinhar estrutura de dados |
| Documentar decisões | Hardcodar "CDL Paulo Afonso" em código novo |

---

## Regras do workspace

- Imports no topo (`no-inline-imports`)
- Switch exaustivo em unions TypeScript
- Responder em português quando o usuário usar português

---

## Arquivos que disparam cuidado extra

Ao editar estes paths, ler contexto amplo e testar impacto:

```
frontend/src/lib/firestore.ts
firestore.rules
firebase/firestore.rules
backend/src/index.ts
backend/src/routes/asaas.ts
netlify.toml
```

---

## Skills e plugins

Use skills do workspace quando aplicável (Next.js, Vercel, deploy, etc.). Para este projeto:

- Deploy frontend: Netlify (`netlify.toml`, `frontend/out`)
- Deploy backend: `backend/scripts/deploy.sh`, aaPanel, PM2
- Firebase: publicar rules de **ambos** `firestore.rules` e `firebase/firestore.rules`

---

## MCP no Cursor

Ver `docs/ai/mcp.md`. Resumo: MCP para docs, logs sanitizados, sandbox — **não** para operar conta bancária real.

---

## Relatórios de etapa

Ao concluir trabalho alinhado ao prompt mestre, criar ou atualizar:

```
docs/implementation/etapa-X-relatorio.md
```

Com: objetivo, arquivos alterados, decisões, riscos, como testar, próxima etapa.

---

## Commit e push

**Somente quando o usuário pedir explicitamente.** Ver instruções em `AGENTS.md` e nas user rules do projeto.
