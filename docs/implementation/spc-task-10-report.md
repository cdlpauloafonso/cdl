# SPC Task 10 — UI balcão + relatório (CDL worktree)

Ver também: `.superpowers/sdd/2026-12-12-spc-consulta-balcao/task-10-report.md`

## Resumo

Interface administrativa do balcão SPC no frontend CDL (`feature/spc-consulta-balcao`), consumindo rotas já existentes em `/api/admin/spc`.

## Arquivos principais

| Área | Caminhos |
|------|----------|
| API cliente | `frontend/src/lib/spc-api.ts` |
| UI | `frontend/src/app/admin/consultas-spc/**`, `frontend/src/components/admin/spc/SpcBalcaoSubnav.tsx` |
| Nav | `frontend/src/app/admin/AdminShell.tsx` |

## Converge

O backend e o mesmo frontend foram portados para `convergegestao.com.br` na branch `feature/spc-consulta-balcao` nesta mesma tarefa (commit separado).

## Checklist spec Task 10

- [x] Página consulta + resultado em sessão
- [x] Histórico resumido
- [x] Relatório filtros + totais
- [x] Nav admin
- [x] Commit local autorizado pelo responsável da sessão