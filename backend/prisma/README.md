# Prisma — schemas

| Arquivo | Status |
|---------|--------|
| `schema.prisma` | **Ativo** — CMS legado em produção |
| `schema.multitenant-draft.prisma` | **Rascunho** — modelo SaaS (Etapa 6); não executar migrate |

O CLI Prisma usa apenas `schema.prisma` por padrão.

Documentação: [docs/architecture/data-model.md](../../docs/architecture/data-model.md)

**TenantDomain (white-label):** enum `TenantDomainSurface` (`public`, `admin`, `api`, `associate`, `platform`, `staging`) + status de verificação DNS. Onboarding: [docs/implementation/12-superadmin-onboarding.md](../../docs/implementation/12-superadmin-onboarding.md).
