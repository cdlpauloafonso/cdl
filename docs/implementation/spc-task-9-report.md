# Task 9 — Frontend API client, config SPC, catálogo balcão

**Data:** 2026-12-15  
**Branch:** `feature/spc-consulta-balcao`  
**Commits:** `feat(spc): admin config and catalog UI` (CDL worktree + Converge local)

## Entregue

- `frontend/src/lib/spc-api.ts` — GET/PUT `/api/admin/spc/config`, POST `/config/test`, CRUD `/balcony-products`, helpers BRL ↔ centavos.
- `frontend/src/components/admin/integrations/SpcIntegrationPanel.tsx` — abas **Credenciais** e **Catálogo balcão**; senha mascarada; ambiente homolog/prod; teste com `confirm()` e aviso de custo.
- `frontend/src/components/admin/integrations/SpcBalconyCatalogPanel.tsx` — listar/criar/editar produtos, insumos opcionais, preços em R$ (centavos na API).
- `frontend/src/app/admin/configuracoes/integracoes/ferramentas/spc/page.tsx`
- `implemented: true` para `spc` em `integration-modules-nav.ts` e `backend/src/lib/integrations/module-registry.ts`.
- Espelho em `convergegestao.com.br` (mesmos arquivos frontend + registry/nav).

## Testes

- `npm run lint` / `npx tsc --noEmit` no CDL worktree: **não executados** — `node_modules`/`next` ausentes no ambiente local (comando falhou). Recomendado rodar após `npm install` no `frontend/`.

## Como validar manualmente

1. Admin logado com módulo SPC liberado pelo superadmin.
2. Abrir `/admin/configuracoes/integracoes/ferramentas/spc`.
3. Salvar credenciais; conferir máscara de senha após reload.
4. Aba catálogo: criar produto com venda ≥ custo; editar/desativar.
5. Teste de conexão: preencher produto + CPF/CNPJ; confirmar diálogo de custo.

## Riscos / pendências

- Teste de config dispara consulta **real** na SPC (by design no backend).
- Usuário WebService é exibido em texto no GET (não mascarado no backend); senha permanece mascarada.
- Task 10 (UI balcão operador) ainda não implementada.

## Push

Não realizado (conforme instrução).