# Módulo Associados

Gestão de associados, categorias, contatos e vínculo com planos — evolução do legado Firestore para domínio multi-tenant.

**Status:** Fase A concluída no código (API admin + `tenantId`). Billing na Fase B. Ver [roadmap](../implementation/roadmap.md).

---

## 1. Objetivo

Cadastro completo de associados (empresas e representantes), ciclo de vida (`em_negociacao` → `ativo` → `desativado`), benefícios e portal — base para **mensalidades** (Etapa 8 billing).

---

## 2. Estado atual (legado CDL)

| Item | Implementação |
|------|----------------|
| Coleção Firestore | `associados` |
| Índice CNPJ público | `associadosCnpjIndex/{14digits}` — só `exists`, sem dados |
| Solicitações | `solicitacoesAssociacao` |
| Planos catálogo | `planos` — nome, preço string, periodicidade |
| Admin | `/admin/associados`, import CSV |
| Público | `/associe-se`, create com `status: em_negociacao` |
| Área associado | `/area-associado` — links/benefícios (sem login financeiro) |
| Eventos | `isCnpjCadastradoComoAssociado`, tarifa `amountAssociado` |
| Código | `frontend/src/lib/firestore.ts`, `firestore-planos.ts`, `associados-csv-import.ts` |

### Tipo legado `Associado`

Campos principais: `nome`, `empresa`, `razao_social`, `cnpj`, `telefone`, `email`, `endereco`, `cidade`, `estado`, `plano` (string livre), `codigo_spc`, `aniversariantes`, `status`, `origem`.

**Limitações:**

- `plano` é texto, não FK para `Membership`
- Sem histórico de mensalidades
- Sem portal autenticado por associado
- Sem `tenantId`
- CRUD majoritariamente no **cliente** Firestore

---

## 3. Entidades alvo

| Entidade | Descrição |
|----------|-----------|
| **Associate** | Empresa associada (CNPJ principal) |
| **AssociateContact** | Representantes, financeiro, RH |
| **AssociateCategory** | Segmento (comércio, serviços, …) |
| **AssociatePlan** | Catálogo de planos (evolui `planos`) |
| **Membership** | Vínculo associado ↔ plano com vigência |
| **AssociateDocument** | Contratos, anexos (storage) |

Tipos TypeScript: `packages/core/src/associates/types.ts`

---

## 4. Campos obrigatórios (novo modelo)

```
tenantId
createdAt, updatedAt, createdBy, updatedBy
deletedAt (soft delete)
```

### Associate (conceitual)

| Campo | Tipo | Notas |
|-------|------|-------|
| id | string | |
| tenantId | string | |
| status | `prospect` \| `negotiation` \| `active` \| `suspended` \| `cancelled` | mapear legado |
| legalName | string | razão social |
| tradeName | string | fantasia |
| cnpj | string | 14 dígitos, único por tenant |
| email, phone | string | |
| address | object | cep, street, city, state |
| spcCode | string? | `codigo_spc` |
| categoryId | string? | |
| notes | string? | observações |
| source | `website` \| `admin` \| `import` | |

### Mapeamento legado → alvo

| Legado | Alvo |
|--------|------|
| `em_negociacao` | `negotiation` |
| `ativo` | `active` |
| `desativado` | `suspended` |
| `origem: site` | `source: website` |
| `plano` (string) | `Membership` + `AssociatePlan` |

---

## 5. Regras de negócio

1. **CNPJ único por tenant** — índice `associadosCnpjIndex` com `tenantId` no path ou campo.
2. Público pode criar apenas `negotiation` / `prospect` via formulário validado.
3. Ativação (`active`) é ação **admin** ou workflow após pagamento/assinatura.
4. Desativação não apaga histórico financeiro.
5. Benefícios (`beneficiosAssociados`) por tenant.
6. Evento `associadosOnly`: checagem via índice CNPJ, não listagem de `associados`.

---

## 6. LGPD

- Dados sensíveis: admin only no Firestore (regras atuais corretas para leitura).
- Export CSV admin: audit log.
- Aniversariantes: minimizar exposição em APIs públicas.
- Portal futuro: autenticação + escopo só dos dados do associado logado.

---

## 7. Estrutura de pastas alvo

```
apps/api/src/modules/associates/
  routes/
  services/
  repositories/
  schemas/

apps/web/src/modules/associates/
  admin/
  portal/

packages/core/src/associates/
```

Placeholder backend: `backend/src/modules/associates/`

---

## 8. Migração gradual

| Fase | Ação |
|------|------|
| A | Adicionar `tenantId` em docs `associados` (backfill CDL) |
| B | API admin create/update via Admin SDK |
| C | `AssociatePlan` id em vez de string `plano` |
| D | `Membership` com vigência |
| E | Portal autenticado associado |

---

## 9. Referências

- [billing.md](./billing.md)
- [collections.md](./collections.md)
- [data-model.md](../architecture/data-model.md)
- `firestore.rules` — `associados`, `planos`, `solicitacoesAssociacao`
