---
name: spc-brasil-integration
description: >-
  Integração SPC Brasil (consulta PF/PJ REST, catálogo balcão, cobrança avulsa,
  PIX/caixa, relatório). Use when implementing or changing SPC consultation,
  negativação futura, WebService SPC, codigoProduto, balcão CDL, or when the
  user mentions SPC Brasil, consulta CPF/CNPJ SPC, ou manuais em Modelos/.
---

# SPC Brasil — integração CDL

## Spec canônica

Ler antes de codar: `docs/superpowers/specs/2026-12-12-spc-consulta-balcao-design.md`  
Plano: `docs/superpowers/plans/2026-12-12-spc-consulta-balcao.md`  
Manuais: `../Modelos/Manuais_WebService_Integração_SPCBRASIL_v4.4/` (fora de `cdl/`, workspace)

## Escopo v1 (fazer)

- Consulta **PF/PJ** no **admin** via **REST**
- Catálogo balcão configurável + **insumos opcionais escolhidos na hora**
- Consulta **antes** do pagamento; status `pendente|pago|cortesia|cancelada`
- PIX: gateway **já existente** do tenant; webhook + confirmação manual; cancelar charge em cortesia/cancelada
- Dinheiro → `CashEntry`; cartão maquininha → pago manual sem TEF (`settlement` pendente)
- Histórico = **resumo** apenas; **não** persistir JSON completo; mesmo CPF no mesmo dia = **nova** chamada SPC
- Balcão: solicitante = consultado; **sem** `associateId`
- Desconto: `receivedCents >= custo`, exceto cortesia (`0`)
- Teste de conexão **pode** consumir consulta cobrada

## Fora da v1 (não implementar)

- Negativação / inclusão / exclusão (SOAP registro)
- Portal do associado + fatura mensal (`billingMode=faturada`)
- Cache/reuso de demonstrativo
- Gateway PIX novo; TEF maquininha
- Reajuste automático 6,57% (tabela editável manualmente)

## Contrato REST (consulta)

| Ambiente | URL |
|----------|-----|
| Homolog | `https://treinamento.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao` |
| Prod | `https://api.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao` |

- Auth: **HTTP Basic** (senha **WebService**, ≠ senha web)
- Body: `{ "codigoProduto": "325", "tipoConsumidor": "F"|"J", "documentoConsumidor": "...", "codigoInsumoOpcional": [5180] }`
- Preferir URLs de `REST/API - URL - REST.txt` (não `api.spc.org.br` do Postman)

## Padrões do monorepo

- Credenciais: Firestore `integrations/{tenantId}__spc` + `protectSecretForStorage` (espelhar Asaas)
- Rotas admin sob `/api/admin/spc` (ou `/api/admin/integrations/spc`); montar em `backend/src/index.ts`
- Segredos só no backend; UI com máscara; sem `NEXT_PUBLIC_*` de senha WS
- Valores em **centavos** (integer); todo doc/row com `tenantId`
- PIX: `externalReference` namespaced `cdl:spc:{consultationId}`; estender webhook dispatcher Asaas/Sicoob
- Caixa dinheiro: `backend/src/modules/finance/cash-book-repository.ts`

## Domínio mínimo

`SpcConsultation`: origin `balcao`, billingMode `avulsa`, product + insumos snapshot, protocol, paymentStatus, salePriceCents, receivedCents, spcCostCents, paymentMethod, operatorUserId.

Extrair do retorno só o necessário para o resumo (protocolo, nome PF/PJ). Payload completo **somente** na resposta HTTP da execução.

## Checklist do agente

```
- [ ] Leu o design aprovado
- [ ] Não persiste JSON completo / não cacheia CPF-dia
- [ ] Não implementa negativação
- [ ] Reutiliza PIX existente
- [ ] Valida piso de custo no pay (exceto cortesia)
- [ ] Cancela charge PIX em cortesia/cancelada
- [ ] Logs sem senha WS e sem dump PII completo
```

## Referência detalhada

- URLs SOAP, erros, produtos, exemplos: [reference.md](reference.md)
