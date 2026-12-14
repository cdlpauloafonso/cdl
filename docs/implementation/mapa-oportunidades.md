# Mapa de oportunidades — CDL Platform (comercial)

Última revisão: **2026-12-11**

Documento vivo de **oportunidades de produto** (inspiradas em análise funcional do Supera Entidades e no gap competitivo Entidades 360), ordenadas pelas **dores da operação** e pelo corte **comercializável imediato (GTM)**.

Não é cópia de concorrente. É checklist de capacidades a incorporar no nosso SaaS, no nosso modelo multi-tenant.

**Relacionados:** [roadmap.md](./roadmap.md) · [08-associados-mensalidades.md](./08-associados-mensalidades.md) · [15-modulo-financeiro.md](./15-modulo-financeiro.md) · [../modules/billing.md](../modules/billing.md) · [../modules/collections.md](../modules/collections.md) · [../modules/finance.md](../modules/finance.md) · Spec: [../superpowers/specs/2026-12-11-gtm-comercial-design.md](../superpowers/specs/2026-12-11-gtm-comercial-design.md) · **Plano:** [../superpowers/plans/2026-12-12-gtm-comercial.md](../superpowers/plans/2026-12-12-gtm-comercial.md)

---

## 1. Dores (ordem de prioridade — decisão 2026-12-11)

| # | Dor | Resultado esperado para vender |
|---|-----|--------------------------------|
| **1** | Fechar o mês de mensalidades | Gerar competência, emitir cobrança (Pix/boleto), baixar (webhook/manual), ver o que ficou aberto |
| **2** | Enxergar inadimplência | Aging por associado, régua e-mail/WhatsApp, link `/pagar`, timeline |
| **3** | Organizar o caixa da instituição | Caixa operacional, contas, conciliação básica, visão de saldo/fluxo simples |

---

## 2. Corte GTM — o que precisa estar **funcionando** para comercializar

Critério: o piloto CDL (e um 2º tenant demo) consegue **cobrar mensalidade de ponta a ponta** e mostrar inadimplência, sem depender de planilha. Site + eventos já em produção reforçam o pacote comercial.

| Onda | Nome | Escopo mínimo “verde” | Base de código | Prioridade |
|------|------|------------------------|----------------|------------|
| **GTM-0** | Pacote já vendável (diferencial) | CMS, eventos, inscrição+Asaas, certificados, credenciamento | Produção | Manter estável |
| **GTM-1** | Fechar o mês | Deploy A–C + job mensal + cobrança + webhook + prévia de competência | Etapa 8 A–C | **P0** |
| **GTM-2** | Inadimplência | Deploy D + cron régua + painel aging + timeline | Etapa 8 D | **P0** (após GTM-1) |
| **GTM-3** | Caixa instituição | UI caixa na API + contas bancárias básicas + conciliação usável | Etapa 15 F2–F4 | **P1** |
| **GTM-4** | Endurecimento SaaS | Portal 2ª via (F), multi-tenant onboarding, CI | Etapas 8F, 12, 13 | **P2** |

**Fora do GTM imediato (não bloquear venda):** orçamento completo, NFS-e, cheques, maquineta, plano de contas/DRE, patrimônio, CRM de produtos com comissão, apps nativos.

---

## 3. Backlog de oportunidades (priorizado)

Legenda de status: `ideia` · `spec` · `código` · `deploy` · `produção`

### Onda GTM-1 — Fechar o mês (dor #1)

| ID | Oportunidade | Origem / ref. | Por quê | Status alvo GTM | Pri |
|----|--------------|---------------|---------|-----------------|-----|
| **O1** | Ciclo mensal operacional (sync memberships + generate + charge) | Etapa 8 B/C | Sem isso não fecha o mês | `deploy` → `produção` | P0 |
| **O2** | Cobrança Asaas Pix/boleto + webhook billing idempotente | Etapa 8 C · RNF-04 | Baixa automática auditável | `deploy` → `produção` | P0 |
| **O3** | Prévia de faturamento (Aberta / Não faturada / Faturada) | Supera FAT-01, CFG-23 | Operador vê o que vai gerar antes do job | `ideia` → `código` | P0 |
| **O4** | Estados ricos da fatura/parcela (cadastral × recebimento × cobrança) | Supera FIN-01 R01–R07 | Evita status genérico e erro de cobrança | `ideia` → `spec/código` | P1* |
| **O5** | Reajuste em lote com calcular ≠ gravar | Supera FAT-05 | Comercializa reajuste anual sem surpresa | `ideia` | P2 |
| **O6** | Isenção / meses seletivos no vínculo | Supera CAD-02.08 | Casos reais de CDL (carência) | `ideia` | P2 |

\*O4 pode ser incremental: no GTM-1 basta status de invoice/charge claros na UI; modelo triplo completo entra se o fechamento do mês ainda gerar confusão.

### Onda GTM-2 — Inadimplência (dor #2)

| ID | Oportunidade | Origem / ref. | Por quê | Status alvo GTM | Pri |
|----|--------------|---------------|---------|-----------------|-----|
| **O7** | Régua D-7…D+30 (e-mail + WhatsApp) + cron | Etapa 8 D · collections | Recuperação ética e LGPD | `deploy` → `produção` | P0 |
| **O8** | Painel de inadimplência por associado (qtd, acréscimo, total, export) | Supera FIN-09 | “Enxergar” — não só enviar mensagem | `ideia` → `código` | P0 |
| **O9** | Link `/pagar` + token + 2ª via mínima (sem portal full) | Etapa 8 D/F parcial | Conversão do lembrete | `deploy` | P0 |
| **O10** | Timeline de cobrança na fatura | Collections | Transparência operacional | `código` → `produção` | P1 |
| **O11** | Declaração de quitação (modelo + emissão) | Supera CFG-09, REL-06 | Documento que CDL emite com frequência | `ideia` | P2 |

### Onda GTM-3 — Caixa da instituição (dor #3)

| ID | Oportunidade | Origem / ref. | Por quê | Status alvo GTM | Pri |
|----|--------------|---------------|---------|-----------------|-----|
| **O12** | Livro caixa via API + UI `/admin/financeiro/caixa` | Etapa 15 F3 | Substitui planilha/legado client | `código` parcial → `produção` | P1 |
| **O13** | Contas bancárias + saldo | Etapa 15 F4 · CFG-22 | Tesouraria mínima | `ideia` → `código` | P1 |
| **O14** | Conciliação usável (OFX/CSV ↔ faturas) | Etapa 15 F2 | Fecha banco × sistema | `código` → `produção` | P1 |
| **O15** | Transferência entre contas (anti-dupla contagem) | Supera FIN-03/08 RF-22 | Evita saldo errado | `ideia` | P2 |
| **O16** | Fluxo de caixa simplificado (projeção títulos elegíveis) | Supera FIN-08 C01–C03 | Visão gerencial sem ERP | `ideia` | P2 |
| **O17** | Contas a pagar + fornecedor enxuto | Etapa 15 F5 · FIN-02 | Despesas da entidade | `ideia` | P2 |

### Onda GTM-4 / backlog — reforço SaaS (não bloqueia 1ª venda)

| ID | Oportunidade | Pri | Nota |
|----|--------------|-----|------|
| **O18** | Portal associado autenticado (faturas + 2ª via) | P2 | Etapa 8 F |
| **O19** | Motivos de cancelamento / situação parametrizada | P2 | Supera CFG-15 |
| **O20** | Tarefa/follow-up ligada ao associado | P3 | Supera TAR-01 |
| **O21** | Centro de custo / plano de contas | P3 | Só sob demanda tenant |
| **O22** | Orçamento vs realizado | P3 | Fora GTM |
| **O23** | NFS-e / fiscal | P3 | Integração sob demanda |

---

## 4. Ordem de implantação (sequência operacional)

```
GTM-0 (já no ar: site + eventos)
    │
    ▼
GTM-1  Fechar mês
    │  1. Operacional deploy Etapa 8 A–C (Prisma, rules, backfills, Asaas webhook)
    │  2. O1+O2 verdes em prod (gerar → cobrar → baixar)
    │  3. O3 prévia de competência (bloqueante de UX do fechamento)
    │  4. O4 incremental se status confundir operador
    ▼
GTM-2  Inadimplência
    │  5. Deploy D + cron (O7, O9, O10)
    │  6. O8 painel aging
    ▼
GTM-3  Caixa
    │  7. O12 UI caixa · O14 conciliação · O13 contas
    │  8. O15–O17 se cliente pedir
    ▼
GTM-4  Portal F + superadmin / 2º tenant
```

**Regra:** não começar GTM-3 “bonito” se GTM-1 não estiver em produção cobrando. Não vender “financeiro ERP” até GTM-1+2 estáveis.

---

## 5. Definição de pronto comercial (MVP vendável)

### 5.1 Obrigatório para **primeira venda** (GTM-1 + GTM-2)

- [ ] Associado ativo com membership e plano em centavos
- [ ] Gerar faturas da competência corrente (job + UI)
- [ ] Prévia: listar o que será / foi faturado na competência (O3)
- [ ] Emitir Pix ou boleto Asaas a partir da fatura
- [ ] Webhook confirma pagamento e fatura fica `paid` (idempotente)
- [ ] Baixa manual auditada (fallback)
- [ ] Fatura `overdue` entra na régua; **e-mail** com link `/pagar` (WhatsApp = best-effort se ComunicaChat ok)
- [ ] Painel: totais em atraso por associado (O8)
- [ ] Tenant isolado (`tenantId`) nas operações de dinheiro
- [ ] Demo script de 15 minutos documentado (tenant piloto CDL)

### 5.2 Desejável na demo, não bloqueia venda (GTM-3)

- [ ] Admin financeiro: caixa do mês legível (API/UI ou legado `/admin/livro-caixa` até migrar)
- [ ] Conciliação com ao menos um extrato de exemplo

### 5.3 Pós-venda / escala (GTM-4)

- [ ] 2º tenant demo via superadmin / onboarding
- [ ] Portal associado autenticado (2ª via)

---

## 6. Fontes da análise (não-cópia)

| Fonte | Uso |
|-------|-----|
| `supera/` — Supera Entidades Documentação v1.0 | Processos, RFs, cálculos, anti-padrões (portal, caixa, orçamento) |
| Canvas Entidades 360 | Gap comercial de mercado |
| Roadmap Etapas 8 e 15 | O que já existe no código local |

Princípios absorvidos: **idempotência** de remessa/webhook, **precisão em centavos**, **isolamento por entidade**, **calcular ≠ gravar** em reajuste, **filas distintas** situação vs dados no portal.

---

## 7. Histórico de decisões

| Data | Decisão |
|------|---------|
| 2026-12-11 | Dores na ordem: fechar mês → inadimplência → caixa |
| 2026-12-11 | Oportunidades Supera entraram neste mapa com ondas GTM-0…4 |
| 2026-12-11 | Corte comercial = GTM-1+2 obrigatórios; GTM-3 P1; ERP profundo adiado |
| 2026-12-12 | Spec GTM aprovada (defaults builder-check); plano em `docs/superpowers/plans/2026-12-12-gtm-comercial.md` |
