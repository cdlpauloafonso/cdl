# Etapa 2 — Documentação base para IA, Cursor e Claude

**Data:** 2026-07-04  
**Status:** concluída (alterações locais — **sem commit/push**, aguardando autorização)

---

## 1. Objetivo da etapa

Criar base documental para Cursor, Claude e futuros agentes entenderem o produto SaaS multi-instituição e trabalharem de forma organizada e segura.

---

## 2. Arquivos criados

### Raiz

| Arquivo | Conteúdo |
|---------|----------|
| `AGENTS.md` | Instruções principais para agentes; princípios; restrições; mapa do repo |
| `CLAUDE.md` | Instruções resumidas para Claude Code |

### `docs/ai/`

| Arquivo | Conteúdo |
|---------|----------|
| `cursor.md` | Comportamento no Cursor, arquivos de risco, skills |
| `claude.md` | Uso complementar do Claude neste repo |
| `mcp.md` | O que é MCP; permitido/proibido; vs integração bancária |
| `ai-safety.md` | LGPD, segredos, produção, webhooks, checklist |

### `docs/architecture/`

| Arquivo | Conteúdo |
|---------|----------|
| `product-vision.md` | Visão SaaS, cliente piloto CDL, módulos, planos rascunho |
| `overview.md` | Diagrama atual, apps, fluxos críticos, decisões |
| `multitenancy.md` | Institution, tenantId, resolução por domínio, migração |
| `modules.md` | Mapa de módulos (atual vs alvo) |
| `integrations.md` | Asaas, Resend, webhooks, estrutura alvo |

---

## 3. Arquivos alterados

Nenhum arquivo de código ou config de runtime alterado nesta etapa.

---

## 4. Decisões tomadas

1. Documentação em **português** (alinhado ao responsável).
2. Separar **estado atual** vs **alvo SaaS** em cada doc de arquitetura.
3. CDL tratada explicitamente como **primeiro tenant**, não regra fixa.
4. Referências cruzadas entre `AGENTS.md`, auditoria Etapa 0 e política de segredos Etapa 1.
5. MCP documentado como **apoio**, não substituto de API bancária.
6. Não alterar `.cursor/rules/` nesta etapa — reservado para **Etapa 3**.

---

## 5. Coerência com prompt mestre

| Requisito | Atendido |
|-----------|----------|
| `AGENTS.md` com princípios 1–10 | ✅ |
| `CLAUDE.md` com regras de edição | ✅ |
| `docs/ai/mcp.md` com bancos vs MCP | ✅ |
| Visão produto SaaS multi-instituição | ✅ |
| CDL como primeiro tenant | ✅ |
| Sem alterar código de produção | ✅ |
| Sem commit/push | ✅ |

---

## 6. Riscos / pendências

| Item | Observação |
|------|------------|
| `.cursor/rules/project-context.mdc` | Ainda desatualizada — Etapa 3 |
| Docs não lidas automaticamente | Agentes devem ser instruídos a ler `AGENTS.md` |
| Histórico Git Etapa 1 | Ainda não commitada |
| `docs/relatorio-auditoria-arquitetura-2026-07-04.html` | Arquivo HTML pré-existente não integrado — avaliar se mantém ou arquiva |

---

## 7. O que não foi feito

- Etapa 3 (Cursor Rules em `.cursor/rules/`)
- Alteração de código
- Commit ou push
- `docs/architecture/data-model.md` (Etapa 6)

---

## 8. Como validar

1. Abrir `AGENTS.md` — confirmar princípios e restrição de commit.
2. Navegar `docs/architecture/` — visão coerente com auditoria.
3. Confirmar que `docs/ai/mcp.md` deixa claro: bancos ≠ MCP direto.
4. Novo agente no Cursor: pedir "leia AGENTS.md e resuma o projeto" — deve refletir multi-tenant e CDL piloto.

---

## 9. Checklist de conclusão — Etapa 2

- [x] `AGENTS.md`
- [x] `CLAUDE.md`
- [x] `docs/ai/cursor.md`
- [x] `docs/ai/claude.md`
- [x] `docs/ai/mcp.md`
- [x] `docs/ai/ai-safety.md`
- [x] `docs/architecture/product-vision.md`
- [x] `docs/architecture/overview.md`
- [x] `docs/architecture/multitenancy.md`
- [x] `docs/architecture/modules.md`
- [x] `docs/architecture/integrations.md`
- [x] Relatório desta etapa
- [ ] Commit (aguardando autorização)

---

## 10. Próxima etapa recomendada

**Etapa 3 — Regras do Cursor**

Criar `.cursor/rules/`:

- `00-product-vision.mdc`
- `01-architecture.mdc`
- `02-multitenancy.mdc`
- `03-security-lgpd.mdc`
- … (até `12-deployment.mdc`)

Substituir/atualizar `project-context.mdc` (regra incorreta sobre "não instalar Node").

Aguardar validação humana antes de executar.
