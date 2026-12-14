# Módulo Billing (backend)

Fase B — mensalidades manuais via Firestore + Admin SDK.

## Coleções Firestore

| Coleção | Uso |
|---------|-----|
| `memberships` | Vínculo associado ↔ plano |
| `membershipInvoices` | Faturas por competência (YYYY-MM) |
| `auditLogs` | Baixa manual e auditoria |

## Rotas (`/api/admin/billing`)

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | `/invoices` | Lista faturas |
| GET | `/invoices/:id` | Detalhe |
| POST | `/invoices/:id/mark-paid` | Baixa manual + audit log |
| GET | `/memberships` | Lista vínculos |
| POST | `/memberships` | Cria vínculo |
| PATCH | `/memberships/:id` | Atualiza status |
| GET | `/associates/:id/financeiro` | Histórico do associado |
| POST | `/jobs/generate-invoices` | Gera faturas do mês |

## Scripts CLI

```bash
npm run sync:memberships -- --dry-run
npm run billing:generate -- 2026-07
```

Ver: `docs/modules/billing.md`
