# Módulos da plataforma

Mapa dos módulos de negócio: estado **atual (legado CDL)** e **alvo SaaS**.

---

## Legenda de maturidade

| Símbolo | Significado |
|---------|-------------|
| 🟢 | Em produção |
| 🟡 | Parcial / em evolução |
| ⚪ | Planejado |
| 🔴 | Risco conhecido |

---

## 1. CMS institucional

| | |
|--|--|
| **Função** | Site público: páginas, notícias, diretoria, serviços, sobre, nossa cidade |
| **Maturidade** | 🟢 Postgres + 🟡 Firestore para conteúdo dinâmico |
| **Frontend** | `app/institucional`, `app/noticias`, `app/servicos`, admin correspondente |
| **Backend** | `/api/pages`, `/api/news`, `/api/directors`, `/api/services`, `/api/about`, `/api/nossa-cidade` |
| **Auth** | JWT `authMiddleware` (legado) + Firebase admin para partes Firestore |
| **Multi-tenant** | ⚪ Adicionar `tenantId` em Page/News ou namespace Firestore |

---

## 2. Eventos e campanhas

| | |
|--|--|
| **Função** | Landing, inscrição (formulário ou link externo), vouchers, limites |
| **Maturidade** | 🟢 |
| **Frontend** | `institucional/campanhas`, `cenariosetendencias2026`, `firestore.ts` |
| **Backend** | `/api/public/event-inscription`, `/api/admin/campaigns` |
| **Banco** | Firestore `campaigns`, `inscricoes`, `inscricoesByCpf` |
| **Riscos** | 🔴 Listagem pública de inscrições; god module `firestore.ts` |
| **Alvo** | `modules/events` — backend como fonte da verdade para writes |

---

## 3. Pagamentos (inscrição)

| | |
|--|--|
| **Função** | Pix/boleto/cartão via Asaas na inscrição de evento |
| **Maturidade** | 🟢 |
| **Backend** | `/api/asaas/*` |
| **Config** | `.env` + Firestore `integrations/asaas` |
| **Webhook** | `POST /api/asaas/webhook` — 🟡 token opcional (deve ser obrigatório) |
| **Alvo** | Provider em `packages/integrations/providers/asaas` |

---

## 4. Credenciamento

| | |
|--|--|
| **Função** | Check-in no evento (link público + app WebView `/m/:token`) |
| **Maturidade** | 🟢 |
| **Frontend** | Admin eventos, fluxo mobile |
| **Backend** | `/api/credentialing/*`, `credentialing-access.ts` |
| **Banco** | Firestore sessões, flags em campanha/inscrição |
| **Alvo** | `modules/credentialing` |

---

## 5. Certificados

| | |
|--|--|
| **Função** | PDF de participação + envio por e-mail |
| **Maturidade** | 🟢 (recente) |
| **Frontend** | `admin/eventos/certificados` |
| **Backend** | `/api/events/:id/certificates/*`, `certificate-email/*` |
| **Integração** | Resend |
| **Alvo** | `modules/certificates` + templates por tenant |

---

## 6. Associados

| | |
|--|--|
| **Função** | Cadastro "associe-se", planos, benefícios, índice CNPJ |
| **Maturidade** | 🟡 cadastro em produção; mensalidade manual em código local (Fase B) |
| **Frontend** | `associe-se`, `area-associado`, admin associados, `associates-admin-api` |
| **Banco** | Firestore `associados`, `planos`, `associadosCnpjIndex`, `beneficiosAssociados` |
| **Backend** | `GET /api/admin/associates` (Fase A) |
| **Scripts** | `backfill-tenant-associates.mjs`, `import-associados.mjs` |
| **Alvo** | `modules/associates` — Etapa 10 modularização |

---

## 7. Billing / mensalidades

| | |
|--|--|
| **Função** | Planos, cobrança recorrente, inadimplência, régua de cobrança |
| **Maturidade** | 🟡 Fase B (faturas manuais + audit) em código local; Asaas mensalidade ⚪ |
| **Firestore** | `memberships`, `membershipInvoices`, `auditLogs` |
| **Backend** | `/api/admin/billing/*` |
| **Frontend** | `/admin/billing/invoices`, `/admin/associados/financeiro` |
| **Scripts** | `sync-memberships-from-associados.mjs`, `generate-monthly-invoices.mjs` |
| **Alvo** | Fases C–F + `modules/collections` |
| **Integrações** | Asaas (eventos ✅; mensalidade Fase C) — conciliação → **Etapa 15 Financeiro** |

---

## 7b. Financeiro (Etapa 15)

| | |
|--|--|
| **Função** | Tesouraria, conciliação, AP/AR, caixa, relatórios |
| **Maturidade** | ⚪ planejado; conciliação 🟡 código local (sob billing, a migrar) |
| **Legado** | `/admin/livro-caixa` (Firestore client) |
| **Backend (alvo)** | `/api/admin/finance/*` |
| **Frontend (alvo)** | `/admin/financeiro/*` |
| **Doc** | [finance.md](../modules/finance.md) · [15-modulo-financeiro.md](../implementation/15-modulo-financeiro.md) |

---

## 8. Vagas e currículos

| | |
|--|--|
| **Função** | Banco de talentos público |
| **Maturidade** | 🟡 |
| **Banco** | Firestore `vagas`, `curriculos` |
| **Riscos** | Create público em currículos — spam/LGPD |
| **Alvo** | Módulo RH ou submódulo de CMS |

---

## 9. Integrações e interações

| | |
|--|--|
| **Função** | Concentrar APIs, webhooks, mensageria, conciliação |
| **Maturidade** | 🟡 Asaas e Resend implementados; resto ⚪ |
| **Hoje** | Rotas espalhadas em `backend/src/routes/` |
| **Alvo** | `packages/integrations` + `apps/api/modules/integrations-interactions` (Etapa 7) |

Ver `docs/architecture/integrations.md`.

---

## 10. Auth e usuários

| | |
|--|--|
| **Função** | Login admin, papéis, membership por tenant |
| **Maturidade** | 🟡 dupla auth (Firebase + JWT) |
| **Alvo** | Auth unificado + `UserTenantMembership` |

---

## 11. Superadmin (plataforma)

| | |
|--|--|
| **Função** | Criar tenants, planos, limites, suporte |
| **Maturidade** | ⚪ |
| **Alvo** | Etapa 12 — `docs/modules/superadmin.md` |

---

## 12. Relatórios e auditoria

| | |
|--|--|
| **Função** | Métricas, logs de ação, compliance |
| **Maturidade** | 🟡 parcial — baixa manual em `auditLogs`; relatórios ⚪ |
| **Alvo** | `AuditLog` Postgres + `modules/reports` (Etapa 12+) |

---

## Dependências entre módulos

```
        superadmin
             │
    ┌────────┼────────┐
    ▼        ▼        ▼
   cms    associates  events
             │        │
             ▼        ├──► payments (Asaas)
          billing     ├──► credentialing
             │        └──► certificates
             ▼
    integrations-interactions
             │
    Asaas · Resend · WhatsApp · Bancos
```

---

## Módulos ativos — CDL piloto (configuração inicial futura)

```yaml
tenantId: cdl-paulo-afonso
modules:
  cms: true
  events: true
  credentialing: true
  certificates: true
  associates: true
  billing: partial   # Fase B local — manual; gateway na Fase C
  bank_reconciliation: false
```

---

## Referências

- `docs/implementation/roadmap.md` — status das etapas e fases
- `docs/implementation/00-auditoria-inicial.md`

- `docs/architecture/product-vision.md`
- `docs/architecture/overview.md`
- `docs/implementation/00-auditoria-inicial.md`
