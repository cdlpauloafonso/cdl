# AGENTS.md — Instruções para agentes de IA

Este repositório está em transição de **site institucional da CDL Paulo Afonso** para uma **plataforma SaaS multi-instituição** comercializável.

**A CDL Paulo Afonso é o primeiro tenant (cliente piloto), não a regra fixa do sistema.**

Toda regra de negócio, texto, integração e configuração visual deve ser pensada de forma **genérica, parametrizada e preparada para múltiplas instituições** — salvo quando explicitamente marcado como legado temporário.

---

## Visão em uma frase

Plataforma modular para entidades (CDLs, associações, sindicatos, igrejas, realizadores de eventos) gerirem associados, mensalidades, eventos, credenciamento, certificados e integrações — com isolamento por `tenantId`.

---

## Estrutura atual (legado em produção)

```
cdl/
├── frontend/     # Next.js 15 — static export (Netlify)
├── backend/      # Express + Prisma + Firebase Admin (aaPanel/PM2)
├── firebase/     # Firestore rules, indexes
├── firestore.rules
├── docs/         # Documentação de produto, arquitetura, implementação
└── scripts/      # Utilitários operacionais (importações, admin)
```

**Deploy:** frontend em Netlify; API em `apiassas.*` via aaPanel; Firestore projeto `sitecdl`.

**Bancos:** Firestore (dados dinâmicos) + PostgreSQL/Prisma (CMS legado).

---

## Princípios obrigatórios

1. **Todo dado operacional deve ter `tenantId`** — em andamento (Etapa 8 Fase A: novos docs + scripts; backfill prod pendente).
2. **Toda consulta deve respeitar `tenantId`** quando o modelo multi-tenant existir.
3. **Nenhum dado pessoal** (CPF, CNPJ, e-mail, telefone, pagamentos, currículos) em rota ou regra pública sem necessidade e sem proteção.
4. **Pagamentos e webhooks ficam no backend** — nunca confirmar pagamento só no frontend.
5. **Integrações bancárias e de mensageria** ficam no módulo de Integrações e Interações (alvo), não espalhadas no frontend.
6. **MCPs são apoio** ao desenvolvimento e operação assistida — não substituem APIs oficiais de bancos e gateways.
7. **Nunca commitar segredos** — ver `docs/security/secrets-policy.md`.
8. **Nunca criar código exclusivo de um cliente** sem parametrização por tenant/config.
9. **Sempre considerar LGPD** — minimização, consentimento, auditoria.
10. **Sempre documentar decisões** em `docs/implementation/` ou `docs/architecture/`.

---

## Restrições de execução

### Nunca

- Apagar funcionalidades existentes sem substituição equivalente.
- Remover rotas públicas sem compatibilidade ou redirect.
- Gravar segredo no repositório.
- Fazer **commit ou push** sem autorização explícita do responsável.
- Mexer em produção (aaPanel, Netlify, Firebase Console) sem instrução.
- Executar comandos destrutivos (`git push --force`, `hard reset`, etc.) sem confirmação.
- Ignorar checklist de fase em `docs/implementation/`.

### Sempre

- **No início de cada sessão**, sincronizar o git local (`git fetch` + `git status -sb` + `git pull --ff-only`) — trabalho colaborativo (Elislecio + Cassio); o clone pode estar desatualizado. Ver `.cursor/rules/14-git-sync-colaborativo.mdc`. Não descartar alterações locais nem forçar reset/rebase sem autorização.
- Preservar o sistema atual funcionando.
- Usar TypeScript em código novo.
- Validar entradas (Zod ou equivalente) em APIs novas.
- Manter compatibilidade com legado durante migração.
- Gerar relatório ao fim de cada etapa em `docs/implementation/`.
- Ler este arquivo e `docs/architecture/overview.md` antes de mudanças amplas.

---

## Autenticação (estado atual — dupla)

| Sistema | Uso | Onde |
|---------|-----|------|
| Firebase Auth + claim `admin` | Admin moderno (eventos, Firestore) | `frontend` login, `requireAdminAuth` no backend |
| JWT + Prisma `User` | CMS legado (páginas, notícias) | `/api/auth`, `authMiddleware` |

**Não unificar sem plano documentado.** Novas rotas sensíveis devem usar `requireAdminAuth` (Firebase).

---

## Módulos e onde vivem hoje

| Módulo | Frontend | Backend | Banco |
|--------|----------|---------|-------|
| CMS institucional | `app/institucional`, admin | `/api/pages`, `/api/news`, … | Postgres |
| Eventos/inscrições | `firestore.ts`, inscrição | `/api/public`, `/api/asaas` | Firestore |
| Credenciamento | admin + `/m/` | `/api/credentialing` | Firestore |
| Certificados | admin certificados | `/api/events/.../certificates` | Firestore + Resend |
| Associados | associe-se, admin | `GET /api/admin/associates` | Firestore + `tenantId` |
| Mensalidades | `/admin/billing/invoices` | `/api/admin/billing/*` | `memberships`, `membershipInvoices`, `auditLogs` |
| Integrações | admin APIs | `/api/asaas`, `/api/resend` | Firestore `integrations/` |
| Consulta SPC (balcão) | planejado `/admin/consultas-spc` | planejado `/api/admin/spc` | Firestore config + Prisma consultas |

Detalhes: `docs/architecture/modules.md`.

**Skill de agentes (SPC):** `.cursor/skills/spc-brasil-integration/SKILL.md` — obrigatória ao implementar ou alterar integração SPC Brasil.

---

## Arquivos de alto risco (cuidado ao editar)

- `frontend/src/lib/firestore.ts` (~2000+ linhas) — god module
- `firestore.rules` e `firebase/firestore.rules` — manter sincronizados
- `backend/src/index.ts` — ordem de montagem de rotas
- `backend/src/routes/asaas.ts` — pagamentos e webhook
- `netlify.toml` — redirects e build

---

## Documentação de referência

| Documento | Conteúdo |
|-----------|----------|
| `docs/implementation/08-associados-mensalidades.md` | Etapa 8 — fases A–F |
| `docs/implementation/roadmap.md` | **Roadmap etapas 0–15 e fases Etapa 8** |
| `docs/implementation/mapa-oportunidades.md` | **Oportunidades GTM + ordem das dores / prioridade de implantação** |
| `docs/superpowers/specs/2026-12-11-gtm-comercial-design.md` | Spec do corte comercial (mensalidades → inadimplência → caixa) |
| `docs/superpowers/specs/2026-12-12-spc-consulta-balcao-design.md` | Spec aprovada — consulta SPC balcão PF/PJ + cobrança |
| `docs/superpowers/plans/2026-12-12-spc-consulta-balcao.md` | Plano de implementação SPC balcão |
| `.cursor/skills/spc-brasil-integration/` | Skill especialistas integração SPC Brasil |
| `docs/implementation/00-auditoria-inicial.md` | Diagnóstico e riscos |
| `docs/implementation/01-higiene-seguranca.md` | Etapa 1 concluída |
| `docs/security/secrets-policy.md` | Segredos e `.env` |
| `docs/architecture/product-vision.md` | Visão de produto SaaS |
| `docs/architecture/multitenancy.md` | Modelo multi-tenant alvo |
| `docs/ai/ai-safety.md` | Segurança para IA |
| `docs/ai/mcp.md` | Uso de MCPs |

---

## Fluxo de trabalho por fases

1. Ler projeto e docs relevantes.
2. Identificar riscos e listar arquivos a alterar.
3. Propor plano curto ao humano (se mudança grande).
4. Executar mudanças **pequenas**.
5. Preservar produção e legado.
6. Gerar `docs/implementation/etapa-X-relatorio.md`.
7. **Não avançar** para próxima etapa sem checklist.

Ordem: ver `docs/implementation/roadmap.md` (consolidado) e `docs/implementation/00-auditoria-inicial.md` §11.

---

## Comandos úteis (desenvolvimento local)

```bash
# Backend
cd backend && cp .env.example .env && npm install && npm run dev

# Frontend
cd frontend && cp .env.example .env.local && npm install && npm run dev
```

---

## Contato com o responsável

- **Commit/push:** somente quando o responsável pedir e autorizar.
- **Dúvidas de produto:** consultar `docs/architecture/product-vision.md`.
- **Dúvidas de segurança:** consultar `docs/security/secrets-policy.md` e `docs/ai/ai-safety.md`.
