# Superadmin — Plataforma Converge Gestão

Gestão de **instituições (tenants)**, domínios white-label, licenças de módulos e suporte.

**Status:** especificação (Etapa 12). Código parcial: `/platform`, `platformAdmins`, `tenantModuleLicenses` (Firestore).

**Onboarding DNS:** [../implementation/12-superadmin-onboarding.md](../implementation/12-superadmin-onboarding.md)

---

## 1. Objetivo

Permitir que a equipe Converge:

- cadastre novos clientes sem deploy manual por instituição;
- configure **domínios próprios** (site + admin + API);
- ative módulos por plano;
- audite ações e impersonação.

O cliente final **nunca** usa o domínio da plataforma no dia a dia — só seus hosts.

---

## 2. Superfícies

| Superfície | Host exemplo | Quem acessa |
|------------|--------------|-------------|
| **Platform** | `platform.convergegestao.com.br` | Equipe Converge (superadmin) |
| **Public** | `www.cliente.com.br` | Público, associados (cadastro) |
| **Admin** | `admin.cliente.com.br` | Staff do cliente |
| **API** | `api.cliente.com.br` | Frontend, webhooks Asaas |
| **Associate** | `associado.cliente.com.br` | Associado logado (futuro) |

---

## 3. Entidades (Postgres — draft)

| Entidade | Função |
|----------|--------|
| `Institution` | Cliente contratante |
| `TenantDomain` | Host → tenant (`surface`, DNS, SSL) |
| `TenantModule` | Módulos licenciados |
| `TenantSetting` | Branding white-label |
| `TenantSubscription` | Plano comercial |
| `PlatformUser` | Usuário com `isPlatformAdmin` |
| `UserTenantMembership` | Staff do cliente em um tenant |
| `AuditLog` | Ações sensíveis |

Schema: `backend/prisma/schema.multitenant-draft.prisma`

---

## 4. APIs (alvo)

Prefixo: `/api/platform/*` (auth: `platformAdmin`)

| Método | Rota | Função |
|--------|------|--------|
| GET | `/tenants` | Listar instituições |
| POST | `/tenants` | Criar tenant + trial |
| GET | `/tenants/:tenantId` | Detalhe |
| PUT | `/tenants/:tenantId/modules/:moduleId` | Licenciar módulo |
| GET | `/tenants/:tenantId/domains` | Listar domínios |
| POST | `/tenants/:tenantId/domains` | Cadastrar host |
| POST | `/tenants/:tenantId/domains/:id/verify` | Disparar checagem DNS |
| POST | `/tenants/:tenantId/domains/:id/provision-ssl` | Emitir/renovar SSL |
| DELETE | `/tenants/:tenantId/domains/:id` | Desativar host |

Hoje (Firestore): `GET/PUT /api/platform/tenants/:tenantId/modules/:moduleId`.

---

## 5. UI (alvo)

| Rota | Função |
|------|--------|
| `/platform` | Dashboard plataforma |
| `/platform/tenants` | Lista de instituições |
| `/platform/tenants/:id` | Detalhe + domínios + módulos |
| `/platform/tenants/:id/domains` | Wizard DNS |

Parcial hoje: `/platform`, `/platform/modules`.

---

## 6. Branding (`TenantSetting`)

Keys padronizadas (JSON em `value` quando necessário):

| Key | Exemplo |
|-----|---------|
| `branding.tradeName` | CDL Paulo Afonso |
| `branding.logoUrl` | https://… |
| `branding.faviconUrl` | https://… |
| `branding.primaryColor` | `#0369a1` |
| `branding.adminTitle` | Painel CDL Paulo Afonso |
| `contact.whatsapp` | 75999999999 |
| `contact.email` | contato@cliente.com.br |

Carregadas após `resolveTenantFromHost` no frontend (site e admin).

---

## 7. Segurança

- Superadmin: claim Firebase `platformAdmin` ou doc `/platformAdmins/{uid}`.
- Impersonação de tenant: audit log obrigatório; banner visível no admin.
- Domínio só fica `active` após verificação DNS (evita takeover).
- Cross-tenant: 404 genérico em recursos de outro tenant.

---

## 8. Referências

- [tenant-resolution.md](../architecture/tenant-resolution.md)
- [data-model.md](../architecture/data-model.md) §3.2
- [roles-permissions.md](../architecture/roles-permissions.md)
- [12-superadmin-onboarding.md](../implementation/12-superadmin-onboarding.md)
