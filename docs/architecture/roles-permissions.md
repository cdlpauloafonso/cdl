# Papéis e permissões (RBAC)

Modelo de autorização para **plataforma SaaS** e **admin por instituição**.

**Status:** especificação (Etapa 6) — RBAC completo (Role/Permission/Postgres) segue não
implementado. Legado usa Firebase claim `admin` booleano + JWT CMS.

**Exceção parcial já implementada:** vínculo admin↔tenant mínimo via Firestore
(`tenantAdmins/{tenantId}__{uid}`, `backend/src/lib/tenant-admin-store.ts` +
`backend/src/lib/tenant-access.ts`, middleware `requireTenantAccess`) — só resolve "este admin
pode agir por este tenant, sim/não", sem papéis granulares nem permissões por módulo. Aplicado
hoje só nas rotas de credencial de integração (Asaas/Sicoob/ComunicaChat). Não substitui o RBAC
completo descrito abaixo — é uma fatia pragmática para fechar o gap de isolamento de credenciais
por cliente antes da Etapa 6 completa.

---

## 1. Camadas de autorização

```
┌─────────────────────────────────────────┐
│ Platform (superadmin)                   │
│ isPlatformAdmin = true                  │
│ Gerencia Institution, planos, suporte   │
└─────────────────────────────────────────┘
                    │
┌───────────────────v─────────────────────┐
│ Tenant (instituição)                    │
│ UserTenantMembership + Role             │
│ Gerencia dados da própria instituição   │
└─────────────────────────────────────────┘
                    │
┌───────────────────v─────────────────────┐
│ Público                                 │
│ Sem auth ou auth limitada (inscrição)   │
│ Apenas ações explicitamente públicas    │
└─────────────────────────────────────────┘
```

---

## 2. Platform admin (superadmin)

| Capacidade | Permission key |
|------------|----------------|
| Criar/editar Institution | `platform.institutions.manage` |
| Ativar/desativar módulos | `platform.modules.manage` |
| Ver métricas globais | `platform.metrics.read` |
| Suporte / impersonate | `platform.support.impersonate` |
| Gerenciar planos | `platform.billing.plans` |

**Quem:** `PlatformUser.isPlatformAdmin = true`.

**Auditoria obrigatória** em impersonate e alterações de tenant.

---

## 3. Papéis padrão por tenant (system roles)

Criados automaticamente ao provisionar `Institution`.

| Role key | Nome | Descrição |
|----------|------|-----------|
| `tenant_owner` | Proprietário | Acesso total ao tenant |
| `tenant_admin` | Administrador | Quase total, sem billing da plataforma |
| `event_manager` | Eventos | Campanhas, inscrições, credenciamento, certificados |
| `associate_manager` | Associados | Cadastro, planos, benefícios |
| `finance_manager` | Financeiro | Cobranças, conciliação, inadimplência |
| `content_editor` | Conteúdo | CMS, notícias, páginas |
| `support_readonly` | Suporte leitura | Somente leitura operacional |

Instituições podem criar **roles custom** (`isSystem: false`) combinando permissions.

---

## 4. Catálogo de permissions (amostra)

Formato: `{module}.{resource}.{action}`

### CMS

- `cms.pages.read`, `cms.pages.write`, `cms.pages.publish`
- `cms.news.read`, `cms.news.write`, `cms.news.publish`

### Eventos

- `events.campaigns.read`, `events.campaigns.write`, `events.campaigns.publish`
- `events.inscriptions.read`, `events.inscriptions.write`, `events.inscriptions.delete`
- `events.inscriptions.export` — PII; restrito
- `events.payments.read`
- `events.credentialing.operate`
- `events.certificates.issue`, `events.certificates.send`

### Associados

- `associates.records.read`, `associates.records.write`
- `associates.plans.manage`
- `associates.benefits.manage`

### Billing (futuro)

- `billing.invoices.read`, `billing.invoices.create`
- `billing.charges.send`
- `billing.reconciliation.operate`

### Integrações

- `integrations.credentials.read` — mascarado
- `integrations.credentials.write`
- `integrations.webhooks.read`

### Configuração

- `tenant.settings.read`, `tenant.settings.write`
- `tenant.users.invite`, `tenant.users.remove`
- `tenant.roles.manage`

---

## 5. Matriz role → permissions (resumo)

| Permission | owner | admin | event_mgr | content | finance | readonly |
|------------|:-----:|:-----:|:---------:|:-------:|:-------:|:--------:|
| cms.*.write | ✓ | ✓ | | ✓ | | |
| events.* | ✓ | ✓ | ✓ | | | read |
| associates.* | ✓ | ✓ | | | ✓ | read |
| billing.* | ✓ | ✓ | | | ✓ | read |
| integrations.write | ✓ | ✓ | | | | |
| tenant.users.* | ✓ | ✓ | | | | |

Detalhamento completo em seed de permissions na implementação.

---

## 6. Legado vs alvo

| Hoje | Alvo |
|------|------|
| Firebase `admin` claim boolean | `UserTenantMembership` + `Role` |
| `/admins/{uid}` Firestore doc | Sincronizar com `PlatformUser` |
| JWT `User` Prisma CMS | `content_editor` ou deprecar |
| `requireAdminAuth` | `requireAuth` + `requirePermission('events...')` |

### Transição

1. Manter `requireAdminAuth` para rotas existentes.
2. Introduzir `requirePermission` em rotas novas.
3. Mapear claim `admin` → membership `tenant_admin` para CDL.
4. Deprecar claim booleano quando 100% membership.

---

## 7. Firebase custom claims (opcional)

```json
{
  "tenantId": "cdl-paulo-afonso",
  "role": "tenant_admin",
  "permissions": ["events.campaigns.write", "..."]
}
```

**Cuidado:** limite de tamanho do token. Preferir **role id** no token + lookup de permissions no servidor.

Recomendação: token com `{ activeTenantId, roleKeys[] }`; permissions resolvidas no backend com cache.

---

## 8. API — helpers alvo

```typescript
// Conceitual
function requirePermission(...keys: string[]) {
  return async (req, res, next) => {
    const perms = await getEffectivePermissions(req.user.id, req.institutionId);
    if (!keys.every((k) => perms.has(k))) {
      return res.status(403).json({ error: 'Permissão negada' });
    }
    next();
  };
}
```

`getEffectivePermissions` = união das permissions de todos os roles do membership.

---

## 9. Rotas públicas

Sem RBAC de usuário. Proteção por:

- rate limit
- validação de payload
- `tenantId` implícito no recurso (campanha publicada)
- sem listagem de PII

---

## 10. LGPD e permissions sensíveis

Permissions que expõem PII em massa:

- `events.inscriptions.export`
- `associates.records.read` (já sensível)

Exigir:

- role explícita
- log em `AuditLog`
- opcional: confirmação em 2 etapas para export

---

## 11. Convites de usuário (futuro)

```
tenant_admin → invite email → PlatformUser created/linked
→ UserTenantMembership status=invited
→ aceite → status=active
```

---

## 12. Referências

- [data-model.md](./data-model.md)
- [tenant-resolution.md](./tenant-resolution.md)
- `backend/src/lib/admin-auth.ts` (legado)
