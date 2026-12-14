# Resolução de tenant

Como o sistema determina **qual instituição** atende uma requisição HTTP — em site público, API e admin.

**Status:** especificação (Etapa 6). Resolução por domínio (`TenantDomain`, DNS) **não
implementada**. Princípio 2 (membership ativa) tem uma implementação mínima: `resolveTenantId(req)`
continua resolvendo por header `x-tenant-id`/`.env` (não por domínio), mas rotas de credencial de
integração agora exigem também `requireTenantAccess` (`backend/src/lib/tenant-access.ts`) —
vínculo `tenantAdmins` real ou superadmin da plataforma. Fecha o "nunca confiar em tenantId vindo
do cliente sem validação" (princípio 4) para essas rotas especificamente; o restante da API segue
sem essa validação.

---

## 1. Princípios

1. Todo request operacional resolve para **um** `tenantId` (ou falha com 404/403).
2. Usuário autenticado só acessa tenants onde tem **membership ativa**.
3. Resolução por domínio é a fonte primária no **site público**.
4. Nunca confiar em `tenantId` vindo do cliente sem validação (query/body).
5. Superadmin (`isPlatformAdmin`) pode impersonar/listar tenants com auditoria.

---

## 2. Domínio próprio por cliente (white-label)

**Decisão de produto:** cada instituição cliente opera com **marca e domínio próprios**. A plataforma Converge Gestão fornece o software; o usuário final vê o site e o admin da **instituição**, não um produto genérico.

### Mapa de hosts por tenant

| Superfície | Host típico | Resolve para |
|------------|-------------|--------------|
| Site público | `www.{cliente}.com.br` | CMS, campanhas, cadastro associado |
| Admin | `admin.{cliente}.com.br` | `/admin/*` com branding do tenant |
| API | `api.{cliente}.com.br` | Express + webhooks (Asaas, etc.) |
| Associado (futuro) | `associado.{cliente}.com.br` | Portal financeiro / 2ª via |

Todos os hosts do mesmo `tenantId` compartilham:

- `TenantSetting` (logo, cores, favicon, nome)
- `TenantModule` (módulos licenciados)
- Dados Firestore/Postgres filtrados por `tenantId`

### Superadmin (plataforma)

| Host | Uso |
|------|-----|
| `platform.convergegestao.com.br` (exemplo) | Cadastro de tenants, domínios, licenças, suporte |

Não expor painel de cliente nem dados de um tenant no domínio de outro.

### Onboarding de domínio (Etapa 12)

1. Cliente informa domínios desejados.
2. Superadmin registra `TenantDomain` (verificação DNS: CNAME/A).
3. SSL (Let's Encrypt / Netlify / aaPanel) por host.
4. Deploy único multi-tenant ou edge resolve host → tenant.
5. Smoke test: site, login admin, webhook API no domínio do cliente.

---

## 3. Fluxo — site público (Next.js / Netlify)

```
┌─────────────┐
│ Browser     │
│ Host: www.  │
│ cdlpaulo... │
└──────┬──────┘
       │
       v
┌──────────────────────────────────────┐
│ 1. getTenantFromHost(host)           │
│    cache: edge / memória (TTL 5min)  │
└──────┬───────────────────────────────┘
       │
       v
┌──────────────────────────────────────┐
│ 2. Postgres: TenantDomain.host       │
│    → institution.tenantId            │
└──────┬───────────────────────────────┘
       │
       v
┌──────────────────────────────────────┐
│ 3. Carregar TenantSetting (branding) │
│    TenantModule (features ativas)    │
└──────┬───────────────────────────────┘
       │
       v
┌──────────────────────────────────────┐
│ 4. Contexto React / headers internos │
│    tenantId em chamadas API          │
└──────────────────────────────────────┘
```

### Static export (limitação atual)

Next.js com `output: 'export'` **não** tem middleware Node por request.

**Opções de implementação:**

| Opção | Prós | Contras |
|-------|------|---------|
| **A. Build por tenant** | Simples no Netlify | Um deploy por cliente |
| **B. Client-side resolve** | Um build multi-tenant | Flash de conteúdo; host no browser |
| **C. Edge middleware Netlify** | Resolve host no edge | Config extra |
| **D. Migrar para SSR** | Melhor DX multi-tenant | Mudança arquitetural |

**Recomendação fase 1 CDL:** opção **B** com host fixo CDL (comportamento atual) + preparar função `resolveTenant(host)` para opção C.

**Fase 2+:** Edge ou SSR quando houver 2º tenant.

---

## 3. Fluxo — API (Express)

```
Request
  │
  ├─ Host header ──────────────► resolveTenantDomain(host)
  │
  ├─ Authorization Bearer ───────► Firebase verifyIdToken
  │                                 └─► PlatformUser
  │                                 └─► assertMembership(tenantId, userId)
  │
  └─ Rotas públicas (inscrição)
        └─ campaignId no body
              └─ load campaign → assert campaign.tenantId === resolvedTenantId
                 OU resolver tenant só pela campanha se domínio bate
```

### Middleware alvo

```typescript
// Conceitual — não implementado
async function resolveTenantMiddleware(req, res, next) {
  const host = req.headers.host?.split(':')[0]?.toLowerCase();
  const tenant = await tenantRepository.findByHost(host);
  if (!tenant) return res.status(404).json({ error: 'Instituição não encontrada' });
  req.tenantId = tenant.tenantId;
  req.institutionId = tenant.institutionId;
  next();
}

async function requireTenantAccess(req, res, next) {
  if (req.user?.isPlatformAdmin) return next();
  const ok = await membershipRepository.hasAccess(req.user.id, req.institutionId);
  if (!ok) return res.status(403).json({ error: 'Sem acesso a esta instituição' });
  next();
}
```

### Ordem de middlewares (alvo)

```
cors → json → resolveTenant → auth (opcional) → requireTenantAccess → routes
```

**Legado hoje:** sem `resolveTenant`; API única `apiassas.cdlpauloafonso.com` implicitamente CDL.

**Transição:** header interno `X-Tenant-Id` **apenas** server-to-server após validação de domínio — nunca único critério.

---

## 4. Fluxo — admin

1. Login Firebase (como hoje).
2. Carregar `UserTenantMembership` do usuário.
3. Se **um** tenant → selecionar automaticamente.
4. Se **vários** → tela "Escolher instituição" (futuro).
5. Token/session inclui `activeTenantId` (claim custom ou cookie httpOnly).
6. Todas as chamadas admin enviam contexto de tenant (header ou path `/api/t/:tenantId/...`).

### Path prefix (alternativa)

```
/admin                          # UI
/api/admin/campaigns            # hoje — sem tenant no path
/api/tenants/:tenantId/...      # alvo explícito
```

Preferência: **resolver por membership + campaign.tenantId** antes de prefixar todas as rotas (menos breaking).

---

## 5. Firestore (cliente)

**Problema:** SDK cliente não sabe `tenantId` sem config.

**Fase 1:**

- Config Firebase por tenant no futuro (`initFirebase(tenantConfig)`).
- Queries com `where('tenantId', '==', tenantId)` em coleções sensíveis.
- Reduzir leituras client-side; API Admin para listas com PII.

**Fase 2:**

- Rules: `request.auth.token.tenantId == resource.data.tenantId` (quando claims existirem).

---

## 6. Cache

| Camada | Chave | TTL |
|--------|-------|-----|
| Memória API | `tenant:host:{host}` | 5 min |
| Redis (futuro) | idem | 15 min |
| CDN/Netlify | branding estático por tenant | build ou edge |

Invalidar cache ao atualizar `TenantDomain` ou `TenantSetting`.

---

## 7. Ambientes

| Ambiente | Resolução |
|----------|-----------|
| Localhost | `localhost` → tenant dev fixo em `SystemSetting` ou `.env` `DEV_TENANT_ID=cdl-paulo-afonso` |
| Staging | `staging-{tenant}.plataforma.com` ou host real com flag `type: staging` |
| Produção | Host real verificado |

```env
# backend/.env — desenvolvimento
DEV_TENANT_ID=cdl-paulo-afonso
DEV_TENANT_HOST=localhost
```

---

## 8. Falhas e respostas

| Situação | HTTP | Mensagem |
|----------|------|----------|
| Host desconhecido | 404 | Instituição não encontrada |
| Tenant suspenso | 403 | Conta suspensa |
| Módulo desativado | 403 | Funcionalidade não disponível |
| Cross-tenant | 403 | Acesso negado |
| Sem auth admin | 401 | Token não informado |

Não vazar existência de recursos de outro tenant (IDOR): retornar 404 genérico quando `resource.tenantId !== req.tenantId`.

---

## 9. CDL piloto — mapeamento atual

| Host | Tipo | tenantId |
|------|------|----------|
| `www.cdlpauloafonso.com` | public | `cdl-paulo-afonso` |
| `cdlpauloafonso.com` | public (redirect www) | `cdl-paulo-afonso` |
| `apiassas.cdlpauloafonso.com` | api (transição) | `cdl-paulo-afonso` |
| Admin (hoje) | mesmo deploy que site | `cdl-paulo-afonso` — **meta:** `admin.cdlpauloafonso.com` |

**Meta comercial:** todo novo cliente com trio `www` + `admin` + `api` no domínio dele. API central opcional em fase enterprise (`api.convergegestao.com.br` + resolução por Host).

---

## 10. Checklist de implementação (futuro)

- [ ] Tabela `TenantDomain` populada (surfaces: public, admin, api)
- [ ] Job verificação DNS TXT `_converge-verify.*`
- [ ] `resolveTenantFromHost()` + testes
- [ ] Middleware Express
- [ ] `DEV_TENANT_ID` em local
- [ ] Backfill Firestore `tenantId`
- [ ] Admin: seletor multi-tenant
- [ ] Testes cross-tenant (Etapa 13)

---

## 11. Referências

- [data-model.md](./data-model.md) — §3.2 TenantDomain
- [superadmin.md](../modules/superadmin.md)
- [12-superadmin-onboarding.md](../implementation/12-superadmin-onboarding.md)
- [roles-permissions.md](./roles-permissions.md)
- [multitenancy.md](./multitenancy.md)
