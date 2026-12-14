# Multi-tenancy — Modelo e estratégia de adoção

## Objetivo

Permitir **múltiplas instituições** na mesma plataforma com isolamento de dados, configuração e módulos — sem vazamento entre tenants.

**Hoje:** single-tenant implícito (CDL Paulo Afonso). **Nenhum `tenantId` no código.**

---

## Conceitos

| Entidade | Descrição |
|----------|-----------|
| **Institution** | Entidade cliente (ex.: CDL Paulo Afonso) |
| **Tenant** | Instância lógica na plataforma; sinônimo operacional de Institution |
| **TenantDomain** | Domínio ou subdomínio (`www.cliente.com`, `cliente.plataforma.com`) |
| **TenantModule** | Módulo ativo (events, billing, cms, …) |
| **TenantSetting** | Logo, cores, nome, redes, limites |
| **UserTenantMembership** | Usuário pertence a um ou mais tenants com Role |

---

## Resolução de tenant (alvo)

Cada cliente acessa o ecossistema pelos **próprios domínios** (white-label). O `Host` HTTP identifica o tenant.

```
www.clientex.com.br          → site público
admin.clientex.com.br        → painel administrativo
api.clientex.com.br          → API do tenant
        ↓
TenantDomain lookup (Postgres)
        ↓
tenantId = "cliente-x"
        ↓
TenantSetting (logo, cores, nome)
        ↓
Todas as queries filtram por tenantId
```

### Padrão de domínios por tenant

| Tipo (`TenantDomain.type`) | Uso | Obrigatório |
|----------------------------|-----|-------------|
| `public` | Site institucional | Sim |
| `admin` | Painel administrativo | Sim |
| `api` | Backend / webhooks | Sim (ou API central + Host) |
| `associate` | Portal do associado | Opcional (Fase F billing) |
| `staging` | Homologação | Opcional |

Alternativa inicial (menor cliente): subdomínio na plataforma (`cliente.convergegestao.com.br`) — **não** é o alvo comercial; domínio próprio é o padrão vendido.

Alternativas técnicas complementares:

- Header `X-Tenant-Id` apenas para API interna/superadmin (nunca critério único em rota pública)
- Superadmin em host separado (`platform.convergegestao.com.br`)

**Regra:** usuário autenticado **não pode** acessar outro tenant.

---

## Onde armazenar dados

| Tipo | Curto prazo | Longo prazo |
|------|-------------|-------------|
| Metadados SaaS (tenant, plano, domínio) | — | PostgreSQL (Prisma) |
| CMS páginas/notícias | Postgres (sem tenantId) | Adicionar `tenantId` ou separar DB |
| Eventos, inscrições, associados | Firestore global | Campo `tenantId` em todo documento |
| Integrações (Asaas, Resend) | `integrations/{id}` global | `integrations/{tenantId}/asaas` ou campo |
| Arquivos (uploads, PDFs) | Pasta local / futuro MinIO | Prefixo `/{tenantId}/` |

### Firestore — estratégia recomendada

**Fase 1:** adicionar campo `tenantId` em coleções operacionais:

```
campaigns/{campaignId}           → tenantId
campaigns/.../inscricoes/...     → herdar do parent ou redundar tenantId
associados/{id}                  → tenantId
integrations/...                 → tenantId
```

**Fase 2:** regras Firestore validam `tenantId` do documento vs tenant resolvido (quando houver auth de tenant).

**Não** criar projeto Firebase por tenant inicialmente (custo operacional alto) — avaliar enterprise depois.

---

## Slugs e unicidade

| Recurso | Hoje | Alvo |
|---------|------|------|
| Campanha/evento slug | Global no Firestore | Único **por tenant** |
| Página CMS slug | Global Postgres | Único por tenant |
| CNPJ associado | Global | Único por tenant |

---

## Configuração visual por tenant

```typescript
// Conceitual — não implementado
interface TenantBranding {
  tenantId: string;
  displayName: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  fontFamily?: string;
}
```

Frontend carrega tema após resolver tenant (domínio ou contexto admin).

---

## Módulos ativos por tenant

```typescript
// Conceitual
type TenantModuleKey =
  | 'cms'
  | 'associates'
  | 'billing'
  | 'events'
  | 'certificates'
  | 'credentialing'
  | 'integrations';

interface TenantModule {
  tenantId: string;
  module: TenantModuleKey;
  enabled: boolean;
  limits?: Record<string, number>;
}
```

CDL piloto: todos os módulos atuais = `enabled: true`.

---

## Campos obrigatórios (entidades novas)

```
tenantId
createdAt
updatedAt
createdBy
updatedBy
deletedAt   // soft delete quando aplicável
```

---

## Migração da CDL (primeiro tenant)

1. Criar `Institution` + `tenantId` fixo `cdl-paulo-afonso` no Postgres.
2. Backfill `tenantId` em documentos Firestore existentes (script Admin SDK).
3. Mapear domínios atuais em `TenantDomain`.
4. Manter URLs e slugs atuais funcionando (compatibilidade).
5. Novos tenants só após isolamento validado em testes.

**Não fazer** migração em massa sem backup e janela de manutenção.

---

## Autenticação multi-tenant

| Camada | Alvo |
|--------|------|
| Token Firebase | Claims: `tenantId`, `role` |
| API | Middleware `resolveTenant` + `assertTenantAccess` |
| Admin superadmin | Role `platform_admin` sem tenant ou com `*` |

Hoje: apenas `admin` booleano — evoluir gradualmente.

---

## Testes de isolamento (obrigatórios antes de 2º tenant)

- [ ] Usuário tenant A não lê campanha tenant B
- [ ] API rejeita `campaignId` de outro tenant
- [ ] Webhook não atualiza inscrição cross-tenant
- [ ] Slug duplicado permitido em tenants diferentes
- [ ] Branding correto por domínio

---

## O que NÃO fazer ainda

- Migrar todos os dados sem plano
- Criar segundo Firebase project sem necessidade
- Quebrar links públicos da CDL
- Exigir `tenantId` em rotas legadas sem fallback

---

## Referências

- `docs/architecture/data-model.md` (Etapa 6)
- `docs/architecture/product-vision.md`
- `docs/implementation/00-auditoria-inicial.md`
