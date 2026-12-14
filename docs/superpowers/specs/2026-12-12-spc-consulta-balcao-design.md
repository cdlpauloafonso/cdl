# Design — Módulo de Consulta SPC (balcão PF/PJ) + cobrança e relatório

**Data:** 2026-12-12  
**Status:** aprovado pelo responsável (2026-12-12)  
**Fonte de manuais:** `Modelos/Manuais_WebService_Integração_SPCBRASIL_v4.4/` (workspace)  
**Tabela comercial de referência:** `Modelos/TABELA ATUALIZADO 2026 - NOVOS.xlsx`  
**Relacionados:** `docs/modules/finance.md`, `docs/modules/billing.md`, `.cursor/rules/08-integrations-interactions.mdc`

---

## Intent e porquê

A CDL presta **consulta SPC** no balcão como serviço avulso: gera custo na SPC e receita para a entidade. Hoje o material de integração existe em `Modelos`, mas a plataforma ainda não opera consulta, cobrança nem relatório no admin.

Este design define a **v1 no admin da CDL**: consultar PF/PJ via WebService, exibir o resultado na hora, registrar recebimento (ou cortesia/cancelamento), lançar no caixa e reportar por período — com modelo pronto para evoluir à área do associado (fatura mensal) sem reescrever o núcleo.

## Goals

1. **Consulta PF/PJ no admin** via API REST SPC Brasil (homolog e produção), com Basic Auth (senha de WebService ≠ senha web).
2. **Catálogo de produtos de balcão** configurável (vários códigos SPC + preço de venda próprio).
3. **Fluxo balcão:** consultar primeiro → registrar recebimento depois (PIX QR reutilizando gateway já ativo do tenant, dinheiro, cartão maquininha).
4. **Separar custo SPC × receita** mesmo em cortesia/cancelada sem cobrança (custo existe se a chamada SPC ocorreu).
5. **Relatório de consultas por período** (volume, produto, status de cobrança, receita, custo, operador).
6. **Skill de agente** no repositório para especialistas em integração SPC (consulta agora; negativação só documentada como futuro).

## Non-goals (v1)

- Negativação / inclusão / exclusão de registro (SOAP de registro) — só previsão de extensão.
- Portal do associado consultando e faturando na mensalidade — só campos/modos reservados.
- Persistência do retorno completo SPC / PDF demonstrativo para reabertura posterior.
- Cache ou reuso do JSON completo para “mesmo CPF no mesmo dia”: cada consulta é uma nova chamada SPC (novo protocolo/custo).
- TEF / integração com maquininha física (confirmação manual no balcão).
- Serasa como provedor separado (exceto produtos já expostos via catálogo SPC se a entidade os tiver contratados).
- Aplicar automaticamente o reajuste de 6,57% (26/12/2026): a tabela é editável; o reajuste é operação de configuração, não job mágico na v1.

## Anti-goals (falha mesmo se “funcionar”)

- Consultar CPF/CNPJ de terceiro no balcão (v1: **solicitante = consultado**).
- Guardar senha WS em frontend / `NEXT_PUBLIC_*` / logs.
- Misturar receita zero com “sem custo” quando a SPC já foi chamada.
- Duplicar cobrança PIX / lançamento de caixa sem idempotência.
- Vincular consulta de balcão a associado na v1 (origem é avulsa da CDL).
- Reexibir demonstrativo completo a partir de consulta anterior do mesmo documento (não há JSON guardado).

## Constraints (projeto + conversa)

- Multi-tenant: toda operação com `tenantId`.
- Segredos WS só no backend (padrão integrations store, como Asaas/Sicoob).
- Valores monetários em **centavos** (integer).
- Dinheiro / caixa: alinhar a `CashEntry` / módulo financeiro alvo (`docs/modules/finance.md`); se o livro-caixa legado ainda for o caminho operacional, o builder escolhe o ponto de integração mínimo sem inventar ERP novo.
- PIX: **reutilizar** o provedor já configurado e ativo do tenant (Sicoob e/ou Asaas existentes) — sem gateway novo.
- LGPD: minimização — histórico só com resumo (`protocolo`, produto, documento, nome, status, custo, receita); payload completo só na resposta da sessão da consulta (não gravar JSON).
- Idempotência de **negócio** no mesmo CPF/dia: **não** deduplicar. Nova solicitação no balcão = nova chamada SPC = novo registro de resumo (e novo custo se a chamada ocorrer).
- Material oficial: REST consulta em  
  - Homolog: `https://treinamento.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao`  
  - Prod: `https://api.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao`  
  (Postman do pacote cita também `api.spc.org.br`; preferir URLs do arquivo `API - URL - REST.txt` do manual v4.4.)
- Auth REST: HTTP Basic (usuário/senha WebService).
- Body típico: `{ codigoProduto, tipoConsumidor: "F"|"J", documentoConsumidor, codigoInsumoOpcional?: [] }`.

## Como (decisões desta conversa)

| Tema | Decisão |
|------|---------|
| Escopo produto | Só consulta PF/PJ no admin; negativação/registro futuro |
| Ordem consulta × pagamento | Consulta primeiro; recebimento depois |
| Origem balcão | Avulsa CDL; **sem** `associateId` |
| Solicitante | Sempre o próprio consultado (segurança/LGPD no balcão) |
| Preço balcão | Catálogo próprio configurável (não coluna de plano de associado) |
| Produtos | Operador escolhe entre **vários** produtos habilitados |
| Tabela planos × serviços | Referência futura (portal associado); versionável; reajuste SPC 6,57% a partir de 26/12/2026 comunicado à entidade |
| Status cobrança | `pendente` \| `pago` \| `cortesia` \| `cancelada` |
| Custo vs receita | Custo SPC registrado se chamada OK; receita pode ser 0 |
| PIX | Reutilizar integração PIX já existente do tenant |
| Baixa PIX | **Webhook automático** marca `pago`; se falhar, operador **confirma manual**. Cortesia/cancelada com PIX aberto → **cancelar cobrança no gateway** |
| Dinheiro / cartão máquina | Ver seção “Caixa e meios de recebimento” (proposta abaixo; liquidação de cartão ainda sem regra operacional da operadora) |
| Insumos opcionais | v1: operador **escolhe na hora** (`codigoInsumoOpcional`); catálogo pode listar insumos disponíveis por produto |
| Desconto no balcão | `receivedCents` pode ser menor que `salePriceCents`, mas **não pode ser menor que o custo**, **exceto cortesia** (`receivedCents = 0`) |
| Teste conexão SPC | **Pode consumir consulta cobrada** (aceito custo no teste) |
| Persistência retorno | Completo só na tela na hora; histórico = resumo; **sem** JSON persistido; mesmo CPF no mesmo dia = nova consulta SPC (sem cache) |
| Skill agentes | Criar skill de projeto após aprovação deste design |

### Caixa e meios de recebimento (proposta — call do builder até haver regra da maquininha)

Ainda não há detalhe de liquidação da operadora de cartão. Proposta para v1:

| Método | Comportamento |
|--------|----------------|
| **Dinheiro** | Confirmação manual → `CashEntry` de receita (caixa físico), idempotente por `consultationId` |
| **PIX** | Charge no gateway ativo + webhook (ou confirmação manual de fallback) → receita alinhada ao padrão de billing/conciliação já usado no tenant; **não** duplicar o mesmo valor como dinheiro no livro-caixa. Opcionalmente espelhar em `CashEntry` só se o financeiro do tenant já fizer isso para PIX de mensalidade — seguir o mesmo padrão |
| **Cartão maquininha** | Confirmação manual de “pago no cartão” na consulta (`paymentMethod=cartao_maquina`, `paymentStatus=pago`); **sem** integração TEF e **sem** assumir D+N da operadora. Registrar como recebimento avulso com flag `settlement=pending_manual` (ou equivalente) para conciliação futura quando a CDL definir o fluxo da maquininha. **Não** lançar como dinheiro no caixa físico |

Quando houver informações da operadora, evoluir cartão para conciliação bancária (extrato × consultas `cartao_maquina`).

## Modelo de domínio (v1)

### Integração SPC (por tenant)

Configuração em store de integrações (ex.: `integrations/spc` ou equivalente):

- ambiente `homolog` | `prod`
- usuário WS + senha WS (mascarada na UI)
- operador / código estação se necessário
- status (ativo, última falha sanitizada)

### Catálogo balcão

`SpcBalconyProduct` (por tenant):

- `productCode` (ex. `325`)
- `name` (ex. Novo SPC Maxi)
- `consumerTypes` (`F`, `J` ou ambos)
- `salePriceCents` (preço cobrado ao consultado — preço de tabela do balcão)
- `costCents` (**obrigatório** na v1 para validar piso de desconto; espelha custo SPC/tabela interna)
- `optionalInsumos`: lista configurável `{ codigo, nome, costCents?, salePriceCents? }` disponíveis naquele produto
- `active`

Na consulta, o operador seleciona zero ou mais insumos; o preço/custo efetivos da consulta somam produto + insumos escolhidos (snapshots na `SpcConsultation`).

### Consulta (`SpcConsultation`)

Campos mínimos:

- `tenantId`, `id`, `createdAt`, `operatorUserId`
- `origin`: `balcao` (v1) | `portal_associado` (reservado)
- `billingMode`: `avulsa` (v1) | `faturada` (reservado)
- `associateId`: null na v1
- `productCode`, `productNameSnapshot`
- `selectedInsumos[]` snapshot `{ codigo, nome, salePriceCents, costCents }`
- `consumerType`, `document` (normalizado), `consumerName` (do retorno, se houver)
- `protocol` / `protocolFormatted` (do retorno)
- `paymentStatus`: `pendente` | `pago` | `cortesia` | `cancelada`
- `salePriceCents` (tabela: produto + insumos), `receivedCents` (0 se cortesia/cancelada)
- `paymentMethod`: null | `pix` | `dinheiro` | `cartao_maquina`
- `spcCostCents` (snapshot custo produto+insumos; 0 só se a consulta **não** chegou a consumir SPC)
- `spcCalledAt`, `spcSuccess` boolean
- refs opcionais: `cashEntryId`, `pixChargeId` / idempotency key; cancelamento de charge se cortesia/cancelada

**Regras de valor no `pay`:**

- Cortesia: `receivedCents = 0` (único caso abaixo do custo).
- Caso contrário: `receivedCents >= spcCostCents` e tipicamente `receivedCents <= salePriceCents` (desconto permitido até o piso de custo).
- Cancelada: `receivedCents = 0`; se houver PIX aberto, cancelar no gateway.

**Não persistir** o JSON completo do retorno na v1. Não há cache por documento/dia: reconsultar o mesmo CPF/CNPJ gera nova chamada à SPC e novo item no histórico (apenas resumo).

### Lançamento de caixa / receita

Seguir a tabela “Caixa e meios de recebimento”. Cortesia/cancelada: **sem** lançamento de receita; custo SPC permanece no registro da consulta. Despesa SPC consolidada no AP fica fora da v1 (call do builder).

## Fluxos UI (admin)

1. **Configurações → Integrações → SPC**  
   Credenciais, ambiente, teste de conexão (sem PII em log).

2. **Configurações → Catálogo balcão SPC**  
   CRUD produtos ativos e preços.

3. **Admin → Consultas SPC (balcão)**  
   - Escolher produto → **insumos opcionais na hora** → tipo F/J → documento (próprio) → confirmar ciência LGPD/balcão  
   - Chamar API → exibir resultado na tela (demonstrativo)  
   - Gravar resumo com `paymentStatus=pendente`  
   - Ações: gerar PIX (QR); aguardar webhook **ou** confirmar PIX manual; confirmar dinheiro/cartão; cortesia; cancelar sem cobrança (cancela PIX aberto)  

4. **Configurações → teste SPC**  
   Pode disparar consulta real cobrada (documento/produto de teste); avisar custo na UI.

5. **Relatório por período**  
   Filtros: data, produto, status, operador, método.  
   Totais: qtd, receita (`receivedCents`), custo, cortesia/canceladas (qtd e custo absorvido).

## APIs (alvo)

Prefixo sugerido: `/api/admin/spc` (ou sob `/api/admin/integrations/spc` — call do builder alinhado ao padrão atual de rotas).

| Método | Rota | Função |
|--------|------|--------|
| GET/PUT | `/config` | Config integração |
| POST | `/config/test` | Teste auth/ambiente |
| GET/POST/PATCH | `/balcony-products` | Catálogo |
| POST | `/consultations` | Executar consulta (produto + insumos) + persistir resumo; retorna payload completo **só nesta resposta** |
| GET | `/consultations` | Listagem/filtro |
| GET | `/consultations/:id` | Detalhe resumo (sem payload completo) |
| POST | `/consultations/:id/pay` | Recebimento manual (dinheiro/cartão/PIX fallback); valida piso de custo |
| POST | `/consultations/:id/pix` | Criar cobrança PIX via provider ativo |
| POST | `/consultations/:id/courtesy` | Cortesia; cancela PIX aberto se houver |
| POST | `/consultations/:id/cancel` | Cancelar sem cobrança; cancela PIX aberto se houver |
| GET | `/reports/consultations` | Relatório por período |
| (webhook) | handlers Asaas/Sicoob existentes | Baixa automática PIX → `pago` na consulta (idempotente) |

Toda rota admin: auth + `tenantId` + permissão (ex. `spc.consult`, `spc.configure`, `spc.report`).

## Extensões futuras (não implementar na v1)

- Negativação/registro SOAP (`spcWebService` inclusão/exclusão).
- Portal associado: `origin=portal_associado`, `billingMode=faturada`, itens na fatura mensal (mensalidade + serviços).
- Tabela planos × produtos (colunas da planilha de novos associados) com vigência e reajuste.
- Reabrir demonstrativo a partir de payload arquivado / PDF.
- Solicitante ≠ consultado (quando a política de balcão mudar).

## Skill de agentes (entregável paralelo pós-aprovação)

Criar skill de projeto (ex. `.cursor/skills/spc-brasil-integration/SKILL.md` + `reference.md`) cobrindo:

- URLs, auth, contrato REST de consulta, produtos/exemplos dos manuais
- Regras de domínio deste design (balcão, custo×receita, non-goals)
- Padrão de integração do monorepo CDL
- O que **não** fazer (negativação, persistir PII completa, gateway PIX novo)

## Calls do builder (podem ser decididos sem nova rodada)

1. Storage: Firestore vs Postgres para `SpcConsultation` — preferir o mesmo caminho já usado para integrações/financeiro operacional do tenant; documentar a escolha no plano.
2. Nome exato das rotas e permissões.
3. Despesa SPC no AP/caixa fora da v1 — só campo de custo no registro/relatório.
4. Qual provider PIX quando Sicoob e Asaas estiverem ambos ativos (regra: “provider de billing/PIX default do tenant”).
5. Detalhe de liquidação da maquininha: adiado; usar `settlement=pending_manual` até a CDL informar o fluxo da operadora.
6. Espelhamento PIX → `CashEntry`: copiar o padrão já usado (ou não usado) nas mensalidades do tenant, sem inventar regra nova.

## Critérios de aceite (v1)

- [ ] Configurar SPC homolog e executar consulta PF e PJ com produto + insumos opcionais escolhidos na hora.
- [ ] Resultado completo visível na sessão; após sair, só resumo na listagem; segunda consulta do mesmo documento no mesmo dia dispara nova chamada SPC (sem reuso de JSON).
- [ ] PIX: webhook marca pago; fallback confirmação manual; cortesia/cancelada cancela charge aberto.
- [ ] Dinheiro → caixa físico; cartão → pago manual sem TEF / sem liquidação automática.
- [ ] Desconto até o piso de custo; cortesia é a exceção com receita 0.
- [ ] Teste de conexão pode consumir consulta cobrada (aviso na UI).
- [ ] Relatório por período com totais de receita e contagem por status.
- [ ] Nenhum segredo WS no frontend; logs sem documento completo desnecessário.
- [ ] Skill de agente publicada no repo e referenciada em `AGENTS.md` / docs de integrações.

---

## Aprovação

Aguardando OK do responsável para seguir para o plano de implementação (`writing-plans`) e criação da skill.
`}