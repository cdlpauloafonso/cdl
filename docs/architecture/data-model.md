# Modelo de dados — Plataforma multi-instituição

**Versão:** 1.0 (rascunho — Etapa 6)  
**Status:** documentação e schema draft; **legado não migrado**

---

## 1. Visão geral

A plataforma usa **dois armazenamentos** com papéis distintos:

| Store | Responsabilidade |
|-------|------------------|
| **PostgreSQL (Prisma)** | Metadados SaaS: instituições, domínios, usuários, papéis, planos, auditoria, configurações |
| **Firestore** | Dados operacionais dinâmicos: eventos, inscrições, associados, integrações (com `tenantId`) |

O CMS legado (Page, News, …) hoje está no Postgres **sem** `tenantId` — migração gradual na Fase 6b+.

---

## 2. Identificadores

| Campo | Formato | Exemplo CDL piloto |
|-------|---------|-------------------|
| `tenantId` | slug kebab-case, estável | `cdl-paulo-afonso` |
| `institutionId` | CUID ou UUID (PK Prisma) | `clx...` |
| Firestore doc id | pode manter IDs atuais | `vwbSdJs8MEfoPXwcLtid` (campanha) |

**Regra:** `tenantId` é o identificador lógico em código, logs e Firestore. `institutionId` é PK relacional.

---

## 3. Entidades centrais (PostgreSQL)

### 3.1 Institution

Representa a **entidade cliente** contratante da plataforma.

| Campo | Tipo | Notas |
|-------|------|-------|
| id | String @id | CUID |
| tenantId | String @unique | Slug público estável |
| legalName | String | Razão social |
| tradeName | String | Nome fantasia / exibição |
| document | String? | CNPJ (único por instituição) |
| status | Enum | `active`, `suspended`, `trial`, `cancelled` |
| timezone | String | default `America/Bahia` |
| locale | String | default `pt-BR` |
| createdAt, updatedAt | DateTime | |
| createdBy, updatedBy | String? | userId plataforma ou sistema |
| deletedAt | DateTime? | soft delete |

**CDL piloto:**

```yaml
tenantId: cdl-paulo-afonso
tradeName: CDL Paulo Afonso
legalName: Câmara de Dirigentes Lojistas de Paulo Afonso
status: active
```

---

### 3.2 TenantDomain

Mapeia **host HTTP** → instituição (tenant). Base do white-label: cada cliente tem hosts para site, admin e API.

| Campo | Tipo | Notas |
|-------|------|-------|
| id | String @id | CUID |
| institutionId | FK? | Null **somente** para `surface = platform` (superadmin) |
| host | String @unique | Lowercase, sem porta (`www.cliente.com.br`) |
| surface | Enum | `public`, `admin`, `api`, `associate`, `platform`, `staging` |
| kind | Enum | `custom` (domínio do cliente) \| `platform_subdomain` (trial) |
| isPrimary | Boolean | Host canônico daquela surface (ex.: www principal) |
| redirectToHost | String? | Apex/alias → canônico |
| status | Enum | `pending` → `verifying` → `active` \| `failed` \| `disabled` |
| verificationToken | String? | Valor do TXT DNS para prova de propriedade |
| verifiedAt | DateTime? | DNS validado |
| sslProvisionedAt | DateTime? | Certificado emitido |
| lastCheckedAt | DateTime? | Última checagem automática |
| failureReason | Text? | Motivo se `failed` |
| createdAt, updatedAt | DateTime | |
| createdBy | String? | PlatformUser que cadastrou |

**Índices:** `(institutionId, surface, isPrimary)`, `(status)`.

**Regras de negócio:**

1. Por tenant ativo: pelo menos um host `public`, `admin` e `api` com `status = active` (plano Professional+).
2. No máximo um `isPrimary = true` por `(institutionId, surface)`.
3. `resolveTenantFromHost(host)` consulta apenas registros `active`.
4. Host `platform` não pertence a institution — usado só no superadmin.

**Exemplo CDL piloto:**

| host | surface | isPrimary | redirectToHost | status |
|------|---------|-----------|----------------|--------|
| www.cdlpauloafonso.com | public | true | — | active |
| cdlpauloafonso.com | public | false | www.cdlpauloafonso.com | active |
| apiassas.cdlpauloafonso.com | api | true | — | active |
| admin.cdlpauloafonso.com | admin | true | — | pending (meta) |

Fluxo de onboarding: [12-superadmin-onboarding.md](../implementation/12-superadmin-onboarding.md).

---

### 3.3 TenantModule

Módulos **ativos** por instituição (feature flags comerciais).

| Campo | Tipo |
|-------|------|
| id | String @id |
| institutionId | FK |
| module | Enum — ver §4 |
| enabled | Boolean |
| limits | Json? | ex.: `{ "inscriptionsPerMonth": 5000 }` |
| enabledAt, disabledAt | DateTime? |
| createdAt, updatedAt | DateTime |

Unique: `(institutionId, module)`.

---

### 3.4 TenantSetting

Configuração **key-value** ou JSON por tenant (branding, contatos, integrações não-secretas).

| Campo | Tipo |
|-------|------|
| id | String @id |
| institutionId | FK |
| key | String | ex.: `branding.primaryColor` |
| value | String @db.Text | JSON stringificado |
| updatedAt | DateTime |
| updatedBy | String? |

Unique: `(institutionId, key)`.

**Exemplos de keys:**

- `branding.logoUrl`, `branding.primaryColor`, `branding.secondaryColor`
- `contact.whatsapp`, `contact.email`, `contact.address`
- `site.heroTitle`, `site.socialLinks`

**Segredos** (API keys) **não** em TenantSetting — ficam em vault/Firestore `integrations` com Admin SDK.

---

### 3.5 PlatformUser

Usuário da plataforma (distinto do `User` legado JWT do CMS).

| Campo | Tipo | Notas |
|-------|------|-------|
| id | String @id | |
| firebaseUid | String? @unique | Auth principal |
| email | String @unique | |
| name | String? | |
| isPlatformAdmin | Boolean | superadmin |
| status | Enum | `active`, `disabled` |
| createdAt, updatedAt | DateTime | |
| lastLoginAt | DateTime? | |

**Migração:** admins Firebase atuais → `PlatformUser` + membership CDL.

---

### 3.6 UserTenantMembership

Usuário pertence a **um ou mais** tenants com papel.

| Campo | Tipo |
|-------|------|
| id | String @id |
| userId | FK → PlatformUser |
| institutionId | FK |
| roleId | FK → Role |
| status | Enum | `active`, `invited`, `removed` |
| invitedAt, joinedAt | DateTime? |
| createdAt, updatedAt | DateTime |
| createdBy | String? |

Unique: `(userId, institutionId)`.

---

### 3.7 Role e Permission

RBAC por tenant + roles globais de plataforma.

**Permission** (catálogo global):

| Campo | Tipo |
|-------|------|
| id | String @id |
| key | String @unique | `events.inscriptions.read` |
| module | String | `events` |
| description | String? |

**Role:**

| Campo | Tipo |
|-------|------|
| id | String @id |
| institutionId | FK? | null = role sistema/plataforma |
| key | String | `tenant_admin`, `event_manager` |
| name | String | Nome exibido |
| isSystem | Boolean | não editável pelo tenant |

Unique: `(institutionId, key)`.

**RolePermission** (N:N):

| roleId | permissionId |

---

### 3.8 AuditLog

Ações relevantes para compliance e suporte.

| Campo | Tipo |
|-------|------|
| id | String @id |
| institutionId | FK? | null = ação plataforma |
| userId | String? | |
| action | String | `inscription.delete`, `billing.charge.create` |
| resourceType | String | `campaign`, `associate` |
| resourceId | String? | |
| metadata | Json? | sanitizado, sem PII completa |
| ipAddress | String? | |
| userAgent | String? | |
| createdAt | DateTime | |

Índices: `(institutionId, createdAt)`, `(resourceType, resourceId)`.

---

### 3.9 SystemSetting

Configuração **global** da plataforma (operador SaaS).

| Campo | Tipo |
|-------|------|
| key | String @id |
| value | String @db.Text |
| updatedAt | DateTime |
| updatedBy | String? |

---

### 3.10 TenantSubscription (comercial — Etapa 12)

| Campo | Tipo |
|-------|------|
| id | String @id |
| institutionId | FK |
| planKey | String | `starter`, `professional` |
| status | Enum | `active`, `past_due`, `cancelled` |
| currentPeriodStart, currentPeriodEnd | DateTime |
| createdAt, updatedAt | DateTime |

---

## 4. Enum TenantModuleKey

```
cms
associates
billing
collections
events
certificates
credentialing
integrations
reports
```

CDL piloto (inicial):

```yaml
cms: true
events: true
credentialing: true
certificates: true
associates: true
billing: false
collections: false
integrations: true
reports: false
```

---

## 5. Firestore — coleções e tenantId

### Campos padrão em documentos operacionais

```typescript
interface TenantScopedDocument {
  tenantId: string;
  createdAt: Timestamp | string;
  updatedAt: Timestamp | string;
  createdBy?: string;
  updatedBy?: string;
  deletedAt?: Timestamp | null;
}
```

### Mapeamento coleção → tenantId

| Coleção | tenantId | Notas |
|---------|----------|-------|
| `campaigns` | obrigatório | backfill CDL |
| `campaigns/{id}/inscricoes` | redundar ou herdar | queries por tenant |
| `associados` | obrigatório | CNPJ único por tenant |
| `planos` | obrigatório | |
| `integrations/{provider}` | → `integrations` com doc id `{tenantId}_{provider}` ou campo | |
| `vagas`, `curriculos` | obrigatório | |
| `beneficiosAssociados` | por tenant ou subdoc | hoje single doc global — refatorar |
| `admins` | opcional platform | admin pode ser cross-tenant via membership Postgres |

### Índices Firestore (futuro)

- `campaigns`: `tenantId` + `published` + `createdAt`
- `associados`: `tenantId` + `cnpj` (via index ou normalização)

---

## 6. Legado Postgres — migração CMS

Modelos atuais **sem** tenantId: `Page`, `News`, `Director`, `Service`, `About`, `SiteSetting`, `ContactMessage`, `User`.

### Estratégia recomendada

**Fase A:** Novas tabelas SaaS em schema separado ou mesmo DB sem tocar legado.

**Fase B:** Adicionar `institutionId` nullable → backfill CDL → NOT NULL → trocar `@@unique([slug])` por `@@unique([institutionId, slug])`.

**Fase C:** Deprecar `User` JWT legado; unificar em `PlatformUser` + Firebase.

| Modelo legado | Ação |
|---------------|------|
| User | Manter até auth unificado |
| Page, News, … | +institutionId na Fase B |
| ContactMessage | +institutionId (mensagens por site) |

---

## 7. Diagrama ER (núcleo SaaS)

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│ Institution  │────<│ TenantDomain │     │ TenantModule │
└──────┬───────┘     └──────────────┘     └──────────────┘
       │
       ├────< TenantSetting
       ├────< TenantSubscription
       ├────< UserTenantMembership >──── PlatformUser
       │              │
       │              v
       │            Role ────< RolePermission >──── Permission
       │
       └────< AuditLog

SystemSetting (global)
```

---

## 8. CDL Paulo Afonso — seed conceitual

```sql
-- Pseudocódigo — executar só após schema ativo e plano de migração

INSERT INTO Institution (tenantId, tradeName, legalName, status)
VALUES ('cdl-paulo-afonso', 'CDL Paulo Afonso', '...', 'active');

INSERT INTO TenantDomain (institutionId, host, surface, kind, isPrimary, redirectToHost, status) VALUES
  (..., 'www.cdlpauloafonso.com', 'public', 'custom', true, NULL, 'active'),
  (..., 'cdlpauloafonso.com', 'public', 'custom', false, 'www.cdlpauloafonso.com', 'active'),
  (..., 'apiassas.cdlpauloafonso.com', 'api', 'custom', true, NULL, 'active');

-- Firestore backfill (Admin SDK script, não SQL):
-- campaigns.*.tenantId = 'cdl-paulo-afonso'
```

---

## 9. Schema Prisma draft

Rascunho **não ativo**: `backend/prisma/schema.multitenant-draft.prisma`

Não executar `prisma migrate` até aprovação e ambiente de staging.

---

## 10. Referências

- [multitenancy.md](./multitenancy.md)
- [tenant-resolution.md](./tenant-resolution.md)
- [roles-permissions.md](./roles-permissions.md)
- [monorepo-migration-plan.md](./monorepo-migration-plan.md)
