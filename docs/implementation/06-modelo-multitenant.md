# Etapa 6 — Modelo base multi-tenant

**Data:** 2026-07-04  
**Status:** concluída (documentação + rascunho Prisma — **sem migrate**, **sem commit/push**)

---

## 1. Objetivo

Documentar modelo conceitual multi-instituição e preparar schema Prisma draft sem alterar legado CDL.

---

## 2. Arquivos criados

| Arquivo | Descrição |
|---------|-----------|
| `docs/architecture/data-model.md` | Entidades, Firestore, migração CMS, diagrama ER |
| `docs/architecture/tenant-resolution.md` | Resolução por Host, API, admin, cache |
| `docs/architecture/roles-permissions.md` | RBAC, roles, permissions, transição legado |
| `backend/prisma/schema.multitenant-draft.prisma` | Schema Prisma **não ativo** |
| `backend/prisma/README.md` | Qual schema usar |

---

## 3. Entidades documentadas

- Institution, TenantDomain, TenantModule, TenantSetting
- PlatformUser, UserTenantMembership
- Role, Permission, RolePermission
- AuditLog, SystemSetting, TenantSubscription

Campos operacionais padrão: `tenantId`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy`, `deletedAt`.

---

## 4. CDL piloto

```yaml
tenantId: cdl-paulo-afonso
domains:
  - host: www.cdlpauloafonso.com
    type: public
    primary: true
  - host: cdlpauloafonso.com
    type: public
    redirect: www.cdlpauloafonso.com
  - host: apiassas.cdlpauloafonso.com
    type: api
    note: transição — meta api.cdlpauloafonso.com ou API central
  # alvo:
  # - host: admin.cdlpauloafonso.com
  #   type: admin
modules: cms, events, credentialing, certificates, associates, integrations
branding:
  tradeName: CDL Paulo Afonso
  # logoUrl, primaryColor — TenantSetting
```

Backfill Firestore: **não executado** — apenas documentado.

---

## 5. O que NÃO foi feito

- `prisma migrate` / alteração de `schema.prisma` ativo
- Backfill de dados Firestore ou Postgres
- Middleware `resolveTenant` no Express
- Alteração de `firestore.rules`
- Quebra do sistema CDL em produção
- Commit ou push

---

## 6. Decisões

1. **Metadados SaaS no Postgres**; operacional dinâmico no Firestore com `tenantId`.
2. **Schema draft separado** para revisão sem risco ao `prisma generate` atual.
3. **tenantId slug** (`cdl-paulo-afonso`) estável em código e Firestore.
4. **Auth:** transição gradual de Firebase `admin` boolean → membership + permissions.
5. **Static export:** resolução de tenant no cliente/edge primeiro; SSR avaliado com 2º tenant.
6. **Domínio próprio por cliente:** cada tenant tem hosts para site (`public`), admin (`admin`) e API (`api`) — SaaS white-label; ver `tenant-resolution.md` §2.

---

## 7. Riscos pendentes

| Risco | Mitigação planejada |
|-------|---------------------|
| CMS slug global | `@@unique([institutionId, slug])` na Fase B |
| Inscrições públicas Firestore | API + rules com tenantId |
| Dois sistemas User | Unificar PlatformUser + deprecar JWT |
| Tamanho claims Firebase | Permissions no servidor, não no token |

---

## 8. Como validar (quando implementar)

1. Seed Institution + TenantDomain CDL
2. `resolveTenantFromHost('www.cdlpauloafonso.com')` → `cdl-paulo-afonso`
3. Teste cross-tenant negado
4. Script backfill Firestore (dry-run)

---

## 9. Checklist — Etapa 6

- [x] `data-model.md`
- [x] `tenant-resolution.md`
- [x] `roles-permissions.md`
- [x] Rascunho Prisma seguro (arquivo separado)
- [x] Sem migração de dados
- [x] Sem quebrar CDL
- [x] Relatório gerado
- [ ] Commit (aguardando autorização)

---

## 10. Próxima etapa

**Etapa 7 — Módulo de Integrações e Interações**

- `docs/architecture/integrations-interactions-module.md`
- `docs/integrations/banking-strategy.md`, `webhooks.md`, `mcp-strategy.md`
- Estrutura inicial `packages/integrations/src/`
- Interfaces `IntegrationProvider`, `WebhookHandler`, etc.

Aguardar validação humana.
