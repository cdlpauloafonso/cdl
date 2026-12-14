# Etapa 12 — Superadmin e onboarding de domínios

Provisionamento de **novo cliente** com domínio próprio (white-label): DNS, SSL e ativação do ecossistema.

**Módulo:** [../modules/superadmin.md](../modules/superadmin.md)  
**Schema:** `backend/prisma/schema.multitenant-draft.prisma` (`TenantDomain`)  
**Resolução:** [../architecture/tenant-resolution.md](../architecture/tenant-resolution.md)

**Status:** ⚪ especificação — implementação após middleware `resolveTenant` (Etapa 10).

---

## 1. Visão do fluxo

```
Superadmin cria Institution
        │
        v
Cadastra TenantDomain (public, admin, api) — status: pending
        │
        v
Cliente configura DNS (instruções na UI)
        │
        v
Plataforma verifica TXT/CNAME — status: verifying → active
        │
        v
SSL provisionado (Netlify / aaPanel / Let's Encrypt)
        │
        v
Ativa TenantModule + TenantSetting (branding)
        │
        v
Smoke test (site, login admin, webhook)
        │
        v
Tenant em produção
```

---

## 2. Checklist — novo cliente

### 2.1 Cadastro (superadmin)

- [ ] Criar `Institution` (`tenantId` slug único, ex.: `camara-xyz`)
- [ ] Definir `TenantSubscription` (plano Starter / Professional / Enterprise)
- [ ] Ativar `TenantModule` conforme plano
- [ ] Criar primeiro `UserTenantMembership` (admin do cliente) ou enviar convite
- [ ] Preencher `TenantSetting` mínimo (tradeName, cores, logo)

### 2.2 Domínios obrigatórios (Professional+)

| surface | Host sugerido | Registro DNS |
|---------|---------------|--------------|
| `public` | `www.{dominio}` | CNAME → Netlify ou A |
| `public` | `{dominio}` (apex) | A/ALIAS ou redirect → www |
| `admin` | `admin.{dominio}` | CNAME → mesmo deploy ou host admin |
| `api` | `api.{dominio}` | A/CNAME → servidor API (aaPanel) |

Opcional trial (`kind = platform_subdomain`):

| surface | Host |
|---------|------|
| public | `{slug}.convergegestao.com.br` |
| admin | `admin-{slug}.convergegestao.com.br` |

### 2.3 Verificação DNS

Para cada `TenantDomain` em `pending`:

1. Gerar `verificationToken` (UUID).
2. Instruir cliente a criar registro:

```
Tipo: TXT
Nome: _converge-verify.www.cliente.com.br
Valor: converge-verify={verificationToken}
```

3. Job ou botão **Verificar DNS** consulta DNS público (Google/Cloudflare resolver).
4. Se OK → `verifiedAt`, `status = verifying` → provisionar SSL → `status = active`.
5. Se falha → `status = failed`, `failureReason` legível.

**Alternativa:** validar controle via CNAME esperado (`{tenantId}.verify.convergegestao.com.br`) em vez de TXT.

### 2.4 SSL

| Superfície | Onde | Ação |
|------------|------|------|
| Site + Admin | Netlify | Adicionar domínio customizado; SSL automático |
| API | aaPanel / Nginx | Let's Encrypt por host; renovação cron |

Campos: `sslProvisionedAt`, falha se certificado expirado (alerta superadmin).

### 2.5 Smoke test (obrigatório antes de `active` comercial)

| # | Teste |
|---|--------|
| 1 | `https://www.cliente.com.br` — home carrega com branding |
| 2 | `https://admin.cliente.com.br/admin/login` — login Firebase |
| 3 | Staff acessa apenas seu tenant |
| 4 | `https://api.cliente.com.br/` — health check API |
| 5 | Webhook Asaas apontando para `api.cliente.com.br/api/asaas/webhook` |
| 6 | Nenhum dado de outro tenant visível |

---

## 3. Registros DNS — exemplos

### Cliente com domínio próprio

**Site (Netlify):**

```
www.cliente.com.br    CNAME   xxx.netlify.app
cliente.com.br        A       75.2.60.5   (ou redirect no registrador → www)
```

**Admin (mesmo projeto Netlify ou subdomínio dedicado):**

```
admin.cliente.com.br  CNAME   xxx.netlify.app
```

**API (VPS aaPanel):**

```
api.cliente.com.br    A       203.0.113.10
```

**Verificação (temporário):**

```
_converge-verify.www.cliente.com.br  TXT  "converge-verify=abc123..."
```

### CDL piloto (estado atual → meta)

| Host | Hoje | Meta |
|------|------|------|
| www.cdlpauloafonso.com | Netlify ✅ | `surface=public`, primary |
| apiassas.cdlpauloafonso.com | aaPanel ✅ | `surface=api` (renomear api.cdlpauloafonso.com opcional) |
| admin.cdlpauloafonso.com | — | `surface=admin` |

---

## 4. Implementação técnica (backlog)

| # | Entrega | Etapa |
|---|---------|-------|
| 1 | `tenantRepository.findByHost(host)` | 10 |
| 2 | Middleware `resolveTenant` | 10 |
| 3 | CRUD `TenantDomain` + verify job | 12 |
| 4 | UI wizard domínios em `/platform` | 12 |
| 5 | Netlify API: add domain per tenant | 12–13 |
| 6 | Nginx template: server_name api.{cliente} | 13 |
| 7 | Cache invalidation on domain change | 10 |

### Pseudocódigo — verificação

```typescript
async function verifyTenantDomain(domainId: string): Promise<void> {
  const domain = await prisma.tenantDomain.findUniqueOrThrow({ where: { id: domainId } });
  const records = await dns.resolveTxt(`_converge-verify.${domain.host}`);
  const expected = `converge-verify=${domain.verificationToken}`;
  const ok = records.flat().includes(expected);
  await prisma.tenantDomain.update({
    where: { id: domainId },
    data: ok
      ? { status: 'verifying', verifiedAt: new Date(), lastCheckedAt: new Date() }
      : { status: 'failed', failureReason: 'TXT não encontrado', lastCheckedAt: new Date() },
  });
}
```

### Pseudocódigo — resolução

```typescript
async function resolveTenantFromHost(host: string): Promise<{ tenantId: string; surface: string } | null> {
  const normalized = host.toLowerCase().split(':')[0];
  const domain = await prisma.tenantDomain.findFirst({
    where: { host: normalized, status: 'active' },
    include: { institution: true },
  });
  if (!domain?.institution) return null;
  return { tenantId: domain.institution.tenantId, surface: domain.surface };
}
```

---

## 5. Estados de `TenantDomain`

```mermaid
stateDiagram-v2
  [*] --> pending: Superadmin cadastra host
  pending --> verifying: Cliente configurou DNS
  verifying --> active: DNS + SSL OK
  verifying --> failed: Timeout / registro inválido
  failed --> pending: Reenviar instruções
  active --> disabled: Offboarding
  disabled --> pending: Reativação
```

---

## 6. Offboarding

1. `Institution.status = cancelled`
2. Todos `TenantDomain.status = disabled`
3. Remover domínios do Netlify/Nginx (ou manter redirect para página de encerramento)
4. Dados Firestore: retenção conforme contrato/LGPD — não apagar sem política

---

## 7. Referências

- [product-vision.md](../architecture/product-vision.md) — white-label
- [multitenancy.md](../architecture/multitenancy.md)
- [deployment/](../deployment/) — Netlify, aaPanel
