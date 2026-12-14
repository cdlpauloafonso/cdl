# Visão de produto — Plataforma SaaS multi-instituição

## Problema

Entidades como CDLs, associações comerciais, sindicatos, instituições religiosas e realizadores de eventos precisam de:

- presença digital institucional;
- gestão de associados e mensalidades;
- eventos com inscrição, pagamento, credenciamento e certificados;
- comunicação (e-mail, WhatsApp);
- integrações financeiras e conciliação;

Hoje cada entidade costuma usar planilhas, sistemas isolados e desenvolvimento sob medida caro.

## Solução

Uma **plataforma modular SaaS** onde cada instituição é um **tenant** com:

- **ecossistema em domínio próprio** — site público, painel administrativo e API sob a marca do cliente (white-label);
- módulos ativáveis por plano (CMS, associados, billing, eventos, certificados, integrações);
- isolamento de dados por `tenantId`;
- integrações centralizadas (Asaas, Resend, bancos, WhatsApp).

> Cada cliente **não** acessa `convergegestao.com.br` no dia a dia — usa **seus** domínios. A plataforma é o motor; a experiência é da instituição.

## White-label e domínio próprio (decisão de produto)

Cada tenant contrata um **ecossistema com cara própria**, não um “subsite” genérico da plataforma.

| Superfície | Exemplo (cliente X) | Função |
|------------|---------------------|--------|
| **Site institucional** | `www.clientex.com.br` | CMS, notícias, eventos, associe-se, benefícios |
| **Painel administrativo** | `admin.clientex.com.br` | Gestão interna (associados, financeiro, eventos…) |
| **API** | `api.clientex.com.br` | Backend do tenant (webhooks, integrações) |
| **Portal associado** (futuro) | `associado.clientex.com.br` ou `/area-associado` | 2ª via, faturas, credenciais |

**Branding por tenant:** logo, cores, favicon, nome exibido, remetente de e-mail, textos institucionais — via `TenantSetting`, sem fork de código.

**Plataforma (superadmin):** domínio separado (ex.: `platform.convergegestao.com.br`) para onboarding de instituições, licenças de módulos e suporte — **não** misturado com o admin do cliente.

Detalhe técnico: [tenant-resolution.md](./tenant-resolution.md) · modelo: [multitenancy.md](./multitenancy.md).

## Cliente piloto

**CDL Paulo Afonso** — primeiro tenant em produção (modelo do que todo cliente terá).

| Superfície | Host atual (piloto) |
|------------|---------------------|
| Site | `www.cdlpauloafonso.com` |
| API | `apiassas.cdlpauloafonso.com` |
| Admin | mesmo build Netlify (transição → `admin.cdlpauloafonso.com`) |
| Firebase | projeto `sitecdl` |

O código e a documentação devem tratar a CDL como **configuração de tenant**, não como hardcode permanente.

## Público-alvo comercial

| Segmento | Necessidades típicas |
|----------|---------------------|
| CDL / Câmara | Associados, eventos, benefícios, comunicação |
| Associação comercial | Mensalidades, inadimplência, portal |
| Sindicato | Associados, cobrança, documentos |
| Instituição religiosa | Membros, eventos, comunicação |
| Realizador de eventos | Inscrições, pagamentos, certificados, credenciamento |

## Proposta de valor

1. **Tudo em um lugar** — site, admin, financeiro, eventos
2. **Modular** — paga e ativa só o que usa
3. **Integrações prontas** — pagamento, e-mail, mensageria, bancos (roadmap)
4. **Conformidade** — LGPD, auditoria, papéis e permissões
5. **Escala** — multi-tenant desde o desenho
6. **White-label real** — domínio próprio por cliente (site + admin + API), não URL compartilhada da plataforma

## Módulos do produto (alvo)

```
┌─────────────────────────────────────────────────────────┐
│                    Superadmin (plataforma)               │
│  instituições · planos · módulos · suporte · métricas   │
└─────────────────────────────────────────────────────────┘
                              │
              ┌───────────────────────────────┐
              │ Módulo Financeiro (Etapa 15)   │
              │ Tesouraria · Conciliação · AP  │
              │ AR · Caixa · Relatórios        │
              └───────────────────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┐
        ▼                     ▼                     ▼
   ┌─────────┐          ┌───────────┐         ┌──────────┐
   │  CMS    │          │ Associados │         │ Eventos  │
   │         │          │ + Billing  │         │ + Certif.│
   └─────────┘          └───────────┘         └──────────┘
        │                     │                     │
        └─────────────────────┼─────────────────────┘
                              ▼
              ┌───────────────────────────────┐
              │ Integrações e Interações       │
              │ Asaas · Resend · WhatsApp ·    │
              │ Bancos · Webhooks · CNAB/OFX   │
              └───────────────────────────────┘
```

## O que já existe (legado CDL)

| Módulo | Maturidade |
|--------|------------|
| CMS institucional | Produção (Postgres + parcial Firestore) |
| Eventos/inscrições | Produção (Firestore + API) |
| Pagamento Asaas | Produção |
| Certificados + Resend | Produção (recente) |
| Credenciamento | Produção |
| Associados | Parcial | Cadastro prod; API admin + `tenantId` local |
| Mensalidades | Parcial (local) | Fase B manual — não deployado |
| Multi-tenant | Parcial (local) | `tenantId` em scripts e novos docs |
| Superadmin | **Não existe** |

## Princípios de produto

1. Não quebrar o que está em produção para a CDL.
2. Parametrizar antes de generalizar (tenant settings, não strings fixas).
3. Backend como fonte da verdade para dinheiro e dados sensíveis.
4. Módulos desligáveis por `TenantModule`.
5. Documentar cada fase antes de codificar em massa.

## Modelo comercial (rascunho)

| Plano | Módulos | Limites |
|-------|---------|---------|
| Starter | CMS + Eventos básico | 1 domínio site, subdomínio admin |
| Professional | + Associados + Billing | Domínios próprios (site + admin + API) |
| Enterprise | + Integrações bancárias | Múltiplos domínios, SLA, branding avançado |

Detalhar em [superadmin.md](./modules/superadmin.md) (Etapa 12).

## Métricas de sucesso

- Tempo de onboarding de novo tenant < 1 dia (meta)
- Zero vazamento cross-tenant
- Uptime API > 99,5%
- Inscrição e pagamento com taxa de erro < 1%

## Roadmap de documentação

- [docs/implementation/roadmap.md](../implementation/roadmap.md) — etapas 0–14 e fases da Etapa 8 (vivo)
- [docs/implementation/00-auditoria-inicial.md](../implementation/00-auditoria-inicial.md) — diagnóstico inicial
