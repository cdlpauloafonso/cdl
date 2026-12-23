# Ajuste — Cadastro de transações financeiras

Plano de ajuste do cadastro de lançamentos do módulo Financeiro. O cadastro atual do livro caixa está **incompleto** para uma gestão financeira completa e precisa ser substituído por um cadastro de transação com identificação, valores, datas, pessoas, contas, parcelamento, anexos e auditoria.

**Especificação de domínio:** [../modules/finance.md](../modules/finance.md)

**Plano do módulo:** [15-modulo-financeiro.md](./15-modulo-financeiro.md)

**Status:** 🟡 T1–T10 no código local · ainda sem publicação e sem tabelas em produção

**Tela atual:** `/admin/financeiro/caixa`

---

## 1. Por que ajustar

O formulário em produção grava um lançamento simples no livro caixa:

| Campo atual | Situação |
|-------------|----------|
| Data única | Não separa competência, emissão, vencimento, pagamento e conciliação |
| Descrição | Existe |
| Categoria | Existe, sem subcategoria |
| Tipo entrada/saída | Não cobre transferência entre contas |
| Valor único | Não separa valor original, desconto, acréscimo, juros, multa, pago e saldo |
| Método PIX / cartão / dinheiro | Não vincula conta financeira |
| Status confirmado / pendente | Mistura confirmação com situação de pagamento |

Esse registro serve para o caixa legado. Ele não sustenta contas a pagar, contas a receber avulsas, baixa parcial, juros, anexos, recorrência nem relatório por competência.

A referência visual sugerida para a primeira tela de cadastro agrupa tipo de movimentação (receita, despesa, transferência), descrição, categoria, valor, data, vencimento, forma de pagamento, cliente/fornecedor, situação financeira e recorrência. O plano abaixo completa esse mínimo.

---

## 2. Campos do cadastro

### A. Identificação da transação

| Campo | Obrigatório |
|-------|-------------|
| ID da transação | Automático |
| Código / número | Automático |
| Tipo: receita, despesa ou transferência | Sim |
| Descrição | Sim |
| Categoria financeira | Sim, exceto transferência |
| Subcategoria | Opcional |
| Centro de custo | Recomendado |
| Unidade / filial | Conforme o sistema |
| Tags / etiquetas | Opcional |

### B. Valores e informações financeiras

| Campo | Obrigatório |
|-------|-------------|
| Valor original | Sim |
| Desconto | Opcional |
| Acréscimo | Opcional |
| Juros | Opcional |
| Multa | Opcional |
| Valor total | Automático |
| Valor pago / recebido | Conforme a situação |
| Saldo restante | Automático |
| Moeda | Padrão BRL |

O valor original fica separado do valor efetivamente pago. Desconto, multa, juros e pagamento parcial dependem dessa separação.

Cálculo:

```
valor total = valor original - desconto + acréscimo + juros + multa
saldo restante = valor total - valor pago/recebido
```

Valores gravados em centavos.

### C. Datas

| Campo | Finalidade |
|-------|------------|
| Data de competência | Período a que a receita ou a despesa pertence |
| Data de emissão | Quando o documento foi emitido |
| Data de lançamento | Quando a transação foi cadastrada |
| Data de vencimento | Quando deve ser paga ou recebida |
| Data de pagamento | Quando foi efetivamente paga ou recebida |
| Data de conciliação | Quando foi conferida no banco |

Competência e pagamento não se confundem. Relatório de resultado usa competência. Fluxo de caixa usa pagamento.

### D. Pessoas envolvidas

- Cliente
- Fornecedor
- Funcionário
- Favorecido
- CPF/CNPJ
- Contato
- Responsável pelo lançamento

A tela deve vincular um cadastro existente ou cadastrar a pessoa sem sair do formulário.

### E. Contas financeiras

- Conta bancária
- Caixa físico
- Carteira digital
- Instituição financeira
- Agência e conta, por referência ao cadastro bancário
- Forma de pagamento
- Meio de recebimento
- Conta de origem
- Conta de destino, nas transferências

Cada transação fica vinculada a uma conta financeira cadastrada à parte. Transferência usa conta de origem e conta de destino.

### F. Parcelamento e recorrência

- Tipo de lançamento: único, parcelado ou recorrente
- Quantidade de parcelas
- Número da parcela
- Valor de cada parcela
- Intervalo de recorrência
- Data da primeira parcela
- Data da última parcela
- Frequência: diária, semanal, quinzenal, mensal, trimestral ou anual
- Data de encerramento
- Geração automática das parcelas

### G. Documentos e anexos

- Nota fiscal
- Recibo
- Comprovante de pagamento
- Boleto
- Contrato
- Outros documentos autorizados

Formatos iniciais: PDF, JPG e PNG.

### H. Controle e auditoria

- Status da transação
- Usuário que cadastrou
- Usuário que alterou
- Data e hora de criação
- Data e hora da última alteração
- Histórico de alterações
- Motivo do cancelamento
- Observações internas

---

## 3. Status

O tipo da movimentação não se mistura com a situação de pagamento.

| Status | Significado |
|--------|-------------|
| Rascunho | Ainda não confirmado |
| Pendente | Aguardando pagamento ou recebimento |
| Parcial | Pago ou recebido em parte |
| Pago | Despesa quitada |
| Recebido | Receita recebida |
| Vencido | Passou do vencimento com saldo em aberto |
| Cancelado | Transação cancelada |
| Estornado | Movimentação revertida |

**Vencido** é calculado pela data de vencimento e pelo saldo em aberto. Não é um status gravado à mão no lugar de pendente ou parcial.

Pago vale para despesa. Recebido vale para receita. Transferência quitada usa um status próprio de concluída, sem entrar como receita nem despesa.

---

## 4. Funcionalidades

### Parcelamento

Despesa de R$ 12.000 em 12 parcelas gera 12 lançamentos ligados à transação principal. A soma das parcelas fecha com o valor total. Diferença de centavos vai para a última parcela.

### Baixa financeira

Registrar pagamento ou recebimento total, parcial e múltiplo. Cada baixa atualiza valor pago, saldo, status e data de pagamento.

### Transferência entre contas

Saída em uma conta e entrada em outra, sem contar como despesa ou receita.

### Agendamento

Programar despesas e receitas futuras e acompanhar vencimentos.

### Conciliação bancária

Comparar lançamentos do sistema com o extrato, inclusive divergência de valor, juros, desconto e pagamento parcial. A conciliação atual exige que a soma das faturas seja igual ao valor da linha.

---

## 5. Estrutura de dados

O cadastro novo não deve continuar crescendo dentro de um único documento de transação do livro caixa.

| Estrutura | Responsabilidade |
|-----------|------------------|
| `transactions` | Cadastro principal |
| `transaction_payments` | Pagamentos e recebimentos |
| `transaction_installments` | Parcelas |
| `financial_categories` | Categorias e subcategorias |
| `financial_accounts` | Contas bancárias, caixa físico e carteiras |
| `cost_centers` | Centros de custo |
| `contacts` | Clientes, fornecedores, funcionários e favorecidos |
| `transaction_attachments` | Anexos |
| `transaction_history` | Auditoria |
| `recurrence_rules` | Regras de recorrência |
| `bank_reconciliations` | Conciliação bancária |

No sistema atual:

- mensalidades e cobranças já estão no PostgreSQL;
- livro caixa e conciliação ainda estão no Firestore;
- o cadastro novo de transações, pagamentos, parcelas, contas, centros de custo, contatos, anexos e histórico deve nascer no PostgreSQL, com `tenantId`;
- o livro caixa legado continua legível até a migração dos lançamentos;
- mensalidade permanece no Billing e passa a ser referenciada pela transação, sem duplicar a fatura.

Anexos ficam em armazenamento de arquivo; a tabela guarda tipo, nome, caminho e vínculo com a transação.

---

## 6. Primeira versão

Campos essenciais para a primeira versão utilizável:

1. Tipo de movimentação
2. Descrição
3. Categoria e subcategoria
4. Valor
5. Data de competência
6. Data de vencimento
7. Data de pagamento / recebimento
8. Cliente ou fornecedor
9. Conta financeira
10. Forma de pagamento
11. Status
12. Centro de custo
13. Parcelamento
14. Observações
15. Anexos

Nessa primeira versão, valor ainda pode ser o valor original, desde que o modelo já reserve desconto, acréscimo, juros, multa, valor pago e saldo. A baixa parcial entra na versão seguinte, antes de tratar o módulo como completo.

---

## 7. Ordem de ajuste

Não iniciar ERP amplo (orçamento, NFS-e, DRE) antes deste cadastro.

| Etapa | Entrega | Depende de |
|-------|---------|------------|
| **T1** | Modelo PostgreSQL das estruturas da seção 5, sem apagar o livro caixa legado | — |
| **T2** | Cadastros de apoio: categorias com subcategoria, contas financeiras, centros de custo e contatos | T1 |
| **T3** | Formulário de transação com os 15 campos essenciais, status e as datas de competência, vencimento e pagamento | T2 |
| **T4** | Baixa total, parcial e múltipla, com valor pago e saldo restante | T3 |
| **T5** | Parcelamento e recorrência com geração automática | T3 |
| **T6** | Transferência entre contas | T2 |
| **T7** | Anexos e histórico de alterações | T3 |
| **T8** | Migração dos lançamentos legados do livro caixa para transações | T3 |
| **T9** | Conciliação passa a aceitar vínculo com a transação, inclusive valor diferente por juros, multa ou desconto | T4 |
| **T10** | Relatórios por competência e por fluxo de caixa | T4, T8 |

### T1 — Modelo

- [x] Tabelas e migração Prisma com `tenantId`
- [x] Valores em centavos
- [x] Código sequencial por tenant
- [x] Status separado do tipo

### T2 — Cadastros de apoio

- [x] Categorias e subcategorias
- [x] Contas financeiras: banco, caixa físico e carteira digital
- [x] Centros de custo
- [x] Contatos com busca e cadastro rápido na tela da transação

### T3 — Formulário

- [x] Substituir o modal atual de `/admin/financeiro/caixa`
- [x] Tipo receita, despesa e transferência
- [x] Campos essenciais da seção 6
- [x] Datas de competência, vencimento e pagamento separadas
- [x] Status da seção 3, com vencido calculado

### T4 — Baixa

- [x] Pagamento e recebimento total
- [x] Pagamento e recebimento parcial
- [x] Vários pagamentos na mesma transação
- [x] Atualização automática de saldo e status

### T5 — Parcelamento e recorrência

- [x] Gerar parcelas vinculadas
- [x] Frequências da seção 2.F
- [x] Encerramento da recorrência
- [x] Gerar automaticamente as próximas ocorrências da recorrência

### T6 — Transferência

- [x] Conta de origem e conta de destino
- [x] Sem efeito de receita ou despesa

### T7 — Anexos e auditoria

- [x] Upload PDF, JPG e PNG
- [x] Histórico de criação, alteração, cancelamento e estorno
- [x] Motivo obrigatório no cancelamento
- [x] Estorno da transação

### T8 — Migração do legado

- [x] Script de `transacoes_livro_caixa` para `transactions`
- [x] Preservar data, descrição, categoria, tipo, valor, método e status
- [x] Backfill de `tenantId`
- [x] Livro caixa antigo permanece somente leitura depois da migração

### T9 — Conciliação

- [x] Vincular linha do extrato à transação
- [x] Aceitar diferença justificada de juros, multa, desconto ou pagamento parcial
- [x] Gravar data de conciliação na transação

### T10 — Relatórios

- [x] Resultado por competência
- [x] Fluxo de caixa por data de pagamento
- [x] Vencidos e saldo em aberto

---

## 8. Fora deste ajuste

- Emissão de NFS-e
- Orçamento
- DRE contábil completa
- Substituição imediata das mensalidades do Billing

Mensalidade continua no Billing. O cadastro novo cobre despesas, receitas avulsas, transferências e o caixa.

---

## 9. Verificação da primeira versão

- [ ] Cadastrar receita, despesa e, quando T6 existir, transferência
- [ ] Impedir gravação sem descrição, valor, competência e conta
- [ ] Separar competência de pagamento na listagem
- [ ] Calcular vencido quando o vencimento passou e o saldo está aberto
- [ ] Gerar parcelas cuja soma fecha com o total
- [ ] Registrar baixa parcial e mostrar saldo restante
- [ ] Anexar PDF e consultar o histórico
- [ ] Migrar um lançamento legado sem perder valor nem data

---

## Referências

- [15-modulo-financeiro.md](./15-modulo-financeiro.md)
- [../modules/finance.md](../modules/finance.md)
- [../modules/bank-reconciliation.md](../modules/bank-reconciliation.md)
