# Design — Corte comercial GTM (mensalidades + inadimplência + caixa mínimo)

**Data:** 2026-12-11  
**Status:** ✅ aprovado pelo responsável em 2026-12-12 (defaults do builder-check confirmados)  
**Mapa:** [../../implementation/mapa-oportunidades.md](../../implementation/mapa-oportunidades.md)  
**Roadmap:** [../../implementation/roadmap.md](../../implementation/roadmap.md)

---

## Intent e porquê

A plataforma já vende presença digital (CMS, eventos, certificados). O bloqueio para comercializar o **núcleo de gestão de entidade** é dinheiro recorrente: fechar competência, cobrar, recuperar atraso e ter caixa legível.

Este design define o **MVP comercializável imediato**: o que precisa funcionar de ponta a ponta no piloto CDL (e ser demonstrável a um segundo tenant), sem transformar o produto em ERP contábil.

## Goals

1. **Fechar o mês:** gerar faturas da competência, emitir Pix/boleto, baixar via webhook ou manual auditada, com prévia do que será faturado.
2. **Enxergar inadimplência:** aging por associado, régua automática, link `/pagar`, timeline.
3. **Caixa mínimo:** livro caixa pela API/UI financeira + conciliação usável + contas bancárias básicas (onda seguinte, sem atrasar 1 e 2).
4. Manter diferencial já em produção (site + eventos) estável.

## Non-goals

- Copiar UI ou fluxos do Supera / Entidades 360.
- Orçamento, NFS-e, cheques, maquineta, DRE, plano de contas completo.
- Portal associado full (auth + carteirinha) na primeira onda — só link de pagamento.
- Apps nativos, CRM de produtos com comissão, multi-entidade consolidada.

## Anti-goals (falha mesmo se “funcionar”)

- Cobrança que duplica baixa (sem idempotência).
- Status único genérico que mistura cancelado, pago e “em cobrança”.
- Expor PII / linha digitável em canais indevidos.
- Deploy parcial que deixa admin 403 sem credenciais/tenantAdmin.

## Constraints (já decididos pelo projeto)

- Dinheiro em **Postgres** (`MembershipInvoice`, `PaymentCharge`, …); associados/planos podem permanecer Firestore referenciados por id.
- Valores em **centavos** (integer).
- Multi-tenant: toda operação de dinheiro com `tenantId`.
- Webhook billing namespaced (`cdl:billing:` / handler separado de inscrição).
- Baixa manual sempre com `AuditLog`.
- Integração Asaas por tenant; Resend / ComunicaChat conforme já modelado.
- Commit/push só com autorização explícita do responsável.

## Como (decisões desta conversa)

| Tema | Decisão |
|------|---------|
| Ordem das dores | Fechar mês → inadimplência → caixa |
| Prioridade de código vs deploy | **Primeiro colocar A–D em produção**; em paralelo só features que destravam UX do fechamento (prévia O3, painel aging O8) |
| O4 estados triplos | Incremental: UI clara invoice/charge no GTM-1; modelo completo se ainda houver confusão |
| Portal | `/pagar` tokenizado no GTM-2; Fase F portal auth = GTM-4 |
| Caixa | GTM-3 após GTM-1+2 verdes; não bloquear venda |

## Ondas entregáveis

### GTM-1 — Fechar o mês (P0)

**Operacional (obrigatório):** Prisma schema em prod, firestore.rules, backfills tenant/integrations/grant-admin, env tenant, redeploy API/FE, webhook Asaas billing, sync+generate em prod.

**Produto:**

- Job/UI gerar faturas; emitir charge; webhook; baixa manual.
- **O3 Prévia de faturamento:** tela ou bloco em `/admin/billing` listando, por competência: associados elegíveis sem fatura / com fatura open / paid / cancelled — alinhado a “Aberta / Não faturada / Faturada” sem copiar Supera.
- Critérios: demo 15 min fecha uma competência sandbox.

### GTM-2 — Inadimplência (P0)

- Cron diário collections; e-mail Resend; WA se ComunicaChat ok.
- **O8 Painel inadimplência:** totais por associado (qtd, valor, dias), filtros, export CSV.
- Timeline na fatura; link `/pagar` funcional.

### GTM-3 — Caixa (P1)

- F3 UI caixa; F2 conciliação em uso real; F4 contas + saldo.
- Fluxo de caixa / AP / transferências = backlog O15–O17.

### GTM-4 — Endurecimento (P2)

- Portal F; superadmin 2º tenant; CI.

## Definition of done comercial

Ver checklist §5 do [mapa-oportunidades.md](../../implementation/mapa-oportunidades.md).

## Calls do builder (defaults)

| Item | Call |
|------|------|
| Prévia (O3) | Nova rota admin + query agregada Postgres; não inventar coleção Firestore |
| Aging (O8) | Agregar `MembershipInvoice` overdue por `associateId` + join dados Firestore associate |
| Cron | Documentar comando PM2/aaPanel; worker já existente no repo |
| Acréscimo FIN-09 | GTM-2 sem multa automática; campo/export só valor em atraso; multa = fase posterior |

## Decisões aprovadas (2026-12-12)

1. GTM-1 = **deploy A–C + O3**; O4 incremental (não bloqueia).
2. GTM-2: **e-mail obrigatório**; WhatsApp best-effort.
3. Primeira venda = **GTM-1+2**; caixa legado ok (GTM-3 não bloqueia).
4. Primeira venda = **tenant piloto CDL**; 2º tenant na GTM-4.
