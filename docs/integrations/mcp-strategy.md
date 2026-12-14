# Estratégia MCP no módulo de integrações

Complementa [docs/ai/mcp.md](../ai/mcp.md) com foco em **Integrações e Interações**.

---

## 1. Papel do MCP

MCP ajuda **desenvolvedores e IA** a:

- ler documentação de providers sem colar segredos;
- consultar OpenAPI local (`/api/asaas/status`, contratos futuros);
- inspecionar logs **sanitizados** de webhooks;
- validar payloads de exemplo em **sandbox**.

MCP **não** substitui:

- chamadas API oficiais de banco;
- confirmação de pagamento;
- envio real de cobrança;
- alteração de credenciais em produção.

---

## 2. Servidores planejados

Pasta: `packages/integrations/src/mcp/`

| Servidor | Ferramentas (exemplo) | Dados permitidos |
|----------|----------------------|------------------|
| **docs-server** | `search_docs`, `get_openapi` | Markdown, OpenAPI pública |
| **sandbox-query-server** | `asaas_sandbox_status`, `list_test_payments` | Sandbox keys apenas |
| **logs-sanitized-server** | `query_integration_logs` | Logs sem PII/tokens |
| **openapi-context-server** | `list_routes`, `get_schema` | Contratos REST internos |

---

## 3. Proibido em MCP

- Credenciais de produção
- `FIREBASE_SERVICE_ACCOUNT_JSON`
- Operações financeiras destrutivas (estorno, baixa real)
- Export em massa de CPF/CNPJ/e-mail
- Deploy ou alteração de Firestore rules

---

## 4. Configuração Cursor

- Tokens MCP em env local / secrets IDE — **não** no repositório
- Documentar novos servidores neste arquivo ao adicionar

---

## 5. Diferença: MCP vs BankingProvider

| | MCP | BankingProvider |
|--|-----|-----------------|
| Ambiente | Dev/ops assistido | Produção homologada |
| Auth | Token dev | OAuth/mTLS/certificado |
| Auditoria | Logs técnicos | AuditLog + compliance |
| LGPD | Dados redigidos | Base legal + minimização |

---

## 6. Roadmap

| Fase | Entrega |
|------|---------|
| 1 | docs-server (ler `docs/integrations/*`) |
| 2 | openapi-context a partir de Express |
| 3 | logs-sanitized após `IntegrationLogWriter` em produção |
| 4 | sandbox-query com credenciais sandbox isoladas |

---

## 7. Referências

- [mcp.md](../ai/mcp.md)
- [integrations-interactions-module.md](../architecture/integrations-interactions-module.md)
