# Visão geral da arquitetura

## Estado atual (2026-07)

```
                    ┌──────────────────┐
                    │   Usuário web    │
                    └────────┬─────────┘
                             │
              ┌──────────────┴──────────────┐
              ▼                             ▼
    ┌─────────────────┐         ┌─────────────────┐
    │ Netlify (static) │         │ aaPanel + PM2    │
    │ Next.js 15       │         │ Express API      │
    │ frontend/        │         │ backend/ :4000   │
    └────────┬─────────┘         └────────┬─────────┘
             │                            │
             │ Firebase Client SDK        │ Firebase Admin SDK
             │ (auth + firestore)         │ Prisma → PostgreSQL
             └────────────┬───────────────┘
                          ▼
                 ┌─────────────────┐
                 │ Firestore        │
                 │ (sitecdl)        │
                 │ campanhas,       │
                 │ inscrições,      │
                 │ associados,      │
                 │ integrations     │
                 └─────────────────┘
                          │
              ┌───────────┴───────────┐
              ▼                       ▼
       ┌────────────┐           ┌────────────┐
       │ Asaas API  │           │ Resend API │
       └────────────┘           └────────────┘
```

## Aplicações

### Frontend (`frontend/`)

| Aspecto | Detalhe |
|---------|---------|
| Framework | Next.js 15, App Router, React 19 |
| Estilo | Tailwind CSS |
| Build produção | `output: 'export'` → pasta `out/` |
| Host | Netlify (`netlify.toml`) |
| Dados | Firebase Client (Firestore, Auth) + `fetch` para API |

**Implicação:** sem servidor Node no edge; rotas dinâmicas dependem de HTML estático + rewrites Netlify + client-side data fetching.

### Backend (`backend/`)

| Aspecto | Detalhe |
|---------|---------|
| Framework | Express 4, TypeScript |
| Auth admin | `requireAdminAuth` (Firebase ID token) |
| Auth CMS | JWT + `authMiddleware` (Prisma User) |
| Host | aaPanel, Nginx reverse proxy |
| Uploads | `UPLOAD_DIR`, servido em `/uploads` |

### Firebase

| Artefato | Caminho |
|----------|---------|
| Rules | `firestore.rules`, `firebase/firestore.rules` |
| Indexes | `firebase/firestore.indexes.json` |
| Config cliente | `frontend/src/lib/firebase.ts` (hardcoded `sitecdl`) |

### PostgreSQL (legado CMS)

- Prisma schema: `backend/prisma/schema.prisma`
- Modelos: User, Page, Director, Service, News, ContactMessage, SiteSetting
- Migrações: **não versionadas** (`.gitignore`) — risco de drift

---

## Fluxos críticos

### Inscrição em evento (público)

```
Browser → POST /api/public/event-inscription (se NEXT_PUBLIC_API_URL)
       → Backend Admin SDK → Firestore inscricoes
       → Valida limite, CPF, campanha publicada
```

Fallback local: write direto Firestore (dev).

### Pagamento inscrição

```
Browser → POST /api/asaas/inscription-payment/*
       → Backend → Asaas API
Webhook ← Asaas → POST /api/asaas/webhook (token header)
       → Atualiza inscrição no Firestore
```

### Certificado por e-mail

```
Admin → POST /api/events/:id/certificates/.../send-email
     → Backend gera PDF (build-pdf.ts)
     → Resend API (config Firestore ou .env)
```

### Admin login

```
Browser → Firebase Auth signIn
       → getDoc /admins/{uid} ou claim admin
       → localStorage cdl_admin_token
       → Bearer em chamadas API admin
```

---

## Pontos de acoplamento CDL (a parametrizar)

- Domínios e URLs em `netlify.toml`, templates de e-mail
- Firebase project `sitecdl` fixo no cliente
- Textos "CDL Paulo Afonso" em PDFs e certificados
- `apiassas.cdlpauloafonso.com` como API única

---

## Arquitetura alvo (SaaS)

```
┌────────────────────────────────────────────────────────────┐
│ apps/web          apps/api          apps/worker (futuro)   │
├────────────────────────────────────────────────────────────┤
│ packages/core · database · integrations · ui · config      │
├────────────────────────────────────────────────────────────┤
│ PostgreSQL (tenants, billing metadata)                     │
│ Firestore / storage per tenant or tenantId namespace       │
└────────────────────────────────────────────────────────────┘
```

Migração: **Strangler Fig** — ver `docs/architecture/multitenancy.md` e futuro `monorepo-migration-plan.md` (Etapa 4).

---

## Decisões arquiteturais registradas

| Decisão | Motivo |
|---------|--------|
| Firestore para eventos/associados | Já em produção, real-time, regras |
| Postgres para CMS legado | Histórico do projeto |
| Static export Netlify | Custo, simplicidade, CDN |
| API separada aaPanel | Asaas/webhooks precisam de Node persistente |
| Inscrição via Admin SDK | Evitar regras Firestore frágeis no cliente |

---

## Riscos arquiteturais abertos

Ver `docs/implementation/00-auditoria-inicial.md` §5–7.

Prioridade: inscrições públicas listáveis; god module `firestore.ts`; ausência de `tenantId`.

---

## Referências

- `docs/architecture/modules.md`
- `docs/architecture/integrations.md`
- `docs/architecture/multitenancy.md`
- `AGENTS.md`
