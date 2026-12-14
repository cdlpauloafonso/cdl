# Estratégia bancária e conciliação

Pesquisa inicial para integrações com bancos brasileiros e arquivos de retorno — **nenhuma implementação real nesta etapa**.

---

## 1. Objetivo

Permitir que tenants da plataforma:

- recebam Pix/boletos e extratos via API ou arquivo;
- conciliem pagamentos com mensalidades e inscrições;
- mantenham auditoria e confiança do match.

**Tudo via `BankingProvider` e `ReconciliationProvider`** — nunca no frontend, nunca via MCP em produção.

---

## 2. Abordagens de integração

| Abordagem | Quando usar |
|-----------|-------------|
| **API REST oficial** | Pix, consulta boleto, webhook — banco com API moderna |
| **OAuth2 / mTLS / certificado A1** | BB, Sicoob, Sicredi, Caixa (convênios) |
| **CNAB 240/400** | Remessa/retorno boleto — amplo no varejo |
| **OFX / CSV** | Conciliação extrato importado manualmente |
| **Open Finance** | Agregação contas, indireto para Pix |
| **Provedor homologado** | Asaas, intermediários — já usado para inscrições |

**CDL hoje:** Asaas para pagamento de inscrição — não substitui conciliação de mensalidades associados.

---

## 3. Catálogo de bancos (status Etapa 7)

Legenda: **Pesquisar** = documentação oficial a validar com compliance do tenant.

| Banco | Status | Autenticação típica | Pix | Boleto | Extrato | Webhook | CNAB | OFX/CSV |
|-------|--------|---------------------|-----|--------|---------|---------|------|---------|
| **Sicoob** | **Sandbox (código pronto, sem credenciais testadas)** | OAuth2 client_credentials + mTLS (certificado ICP-Brasil .pfx, atrelado ao CNPJ/CPF do cooperado); token ~300s | **Implementado** — padrão Bacen (`PUT/GET /cob`), alta confiança | **Implementado, não validado** — Cobrança Bancária V3, campos de fontes de terceiros (não documentação oficial) | Pesquisar | **Implementado** — Pix (`POST /webhook`, payload `{"pix":[...]}`) | Provável | Import |
| **Sicredi** | Pesquisar | Certificado / API cooperativa | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Provável | Import |
| **Banco do Brasil** | Pesquisar | OAuth2, convênio, certificado | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Provável | Import |
| **Caixa** | Pesquisar | Convênio SIAPI, certificado | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Provável | Import |
| **Banco Inter** | Pesquisar | OAuth2 API Banking | Pesquisar | Pesquisar | Pesquisar | Avaliar | Avaliar | Import |
| **Open Finance** | Pesquisar | OAuth regulado BC | Indireto | Indireto | Sim | Variável | N/A | N/A |

### Notas por instituição

**Sicoob** — CONTA PRINCIPAL de cobrança de mensalidades (definido).
Código em `backend/src/lib/sicoob/` (mirror de `backend/src/lib/asaas/`, mesmo padrão pragmático —
`packages/integrations` segue placeholder). `PaymentCharge.provider` (enum `asaas`/`sicoob`) distingue
o gateway; Sicoob é o padrão na UI de faturas, Asaas continua disponível como alternativa.

Pendências antes de produção:
- Obter client_id + certificado `.pfx` de sandbox no Portal Developers (`developers.sicoob.com.br`) — usuário ainda não tem.
- Validar `backend/src/lib/sicoob/boleto.ts` (Cobrança Bancária V3) contra o sandbox real — campos vieram de fóruns de terceiros, não da documentação oficial (portal é SPA, inacessível a fetch automatizado).
- Confirmar a URL do token OAuth2 (`backend/src/lib/sicoob/config.ts`, `tokenUrlFor`) — assumido `auth.sicoob.com.br`, não confirmado.
- `INTEGRATIONS_ENCRYPTION_KEY` deve estar configurada em produção antes de salvar o certificado (mesma chave usada para Asaas/Resend).

**Sicredi**  
Cooperativa — credenciamento por cooperativa, certificado e homologação frequentes. Sem prioridade definida (CDL usa Sicoob).

**Banco do Brasil**  
APIs de cobrança e Pix para convênios; processo burocrático; comum em entidades institucionais.

**Caixa**  
Foco em convênios públicos/grandes volumes; verificar APIs de cobrança bancária.

**Inter**  
API mais acessível para fintechs; bom candidato a **sandbox** para prova de conceito de extrato/Pix.

**Open Finance**  
Útil para leitura de extrato com consentimento do associado; não substitui boleto registrado direto.

---

## 4. Conciliação — modelo de match

```
Extrato (OFX/API/CNAB)
        │
        v
ReconciliationBatch
        │
        v
suggestMatches() ──► confidence: high | medium | low
        │
        v
Usuário confirma (finance_manager)
        │
        v
Baixa em MembershipInvoice + AuditLog
```

Campos registrados:

- `source` (api, ofx, cnab, manual)
- `bankCode`
- `fileName` / `apiRequestId`
- `confidence` do match
- `matchedBy` (auto | user)

---

## 5. Priorização sugerida (produto)

| Fase | Entrega |
|------|---------|
| **A** | Conciliação **OFX/CSV** manual (sem API banco) |
| **B** | Asaas/boletos associados (reuso provider) |
| **C** | API **Inter** ou banco da CDL em sandbox |
| **D** | CNAB retorno cooperativas |
| **E** | Open Finance leitura extrato |

---

## 6. Riscos e compliance

- Certificados A1/A3 — armazenamento seguro (vault, não Git)
- LGPD — extrato contém dados de terceiros
- PCI — evitar trafegar cartão; usar tokenização do gateway
- Homologação bancária — prazos longos; planejar sandbox cedo

---

## 7. Relação com Asaas

| Capacidade | Asaas | Banco direto |
|------------|-------|--------------|
| Pix inscrição evento | ✅ hoje | opcional |
| Mensalidade associado | possível | CNAB/API |
| Conciliação | webhook Asaas | extrato/CNAB |
| Split / subconta | avaliar | N/A |

Estratégia: **Asaas como gateway default**; banco direto para tenants que exigem convênio próprio.

---

## 8. Referências internas

- `packages/integrations/src/core/banking-provider.ts`
- `packages/integrations/src/core/reconciliation-provider.ts`
- [webhooks.md](./webhooks.md)
- [integrations-interactions-module.md](../architecture/integrations-interactions-module.md)

Documentação oficial de cada banco: validar no portal do desenvolvedor antes de implementar.
