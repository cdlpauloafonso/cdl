# MCP — Model Context Protocol neste projeto

## O que é MCP

MCP (Model Context Protocol) permite que ferramentas de IA (Cursor, Claude, etc.) acessem **contexto externo** via servidores especializados: documentação, APIs de leitura, logs, bancos de desenvolvimento, etc.

Neste projeto, MCP é **ferramenta de apoio ao desenvolvimento e operação assistida** — não é a camada de integração com bancos, gateways de pagamento ou mensageria em produção.

---

## Quando usar MCP

| Cenário | Uso |
|---------|-----|
| Consultar documentação interna | Servidor de docs / OpenAPI |
| Entender integrações sem colar código inteiro | Context server sanitizado |
| Debug em desenvolvimento | Logs sanitizados, DB read-only local |
| Explorar sandbox Asaas/Resend | Apenas ambientes de teste |
| Notion, Linear, Slack (se configurados) | Gestão de tarefas e specs |

---

## Quando NÃO usar MCP

| Cenário | Por quê |
|---------|---------|
| Confirmar pagamento em produção | Deve ser webhook/API oficial validada no backend |
| Operar conta bancária real (Pix, boleto, extrato) | Bancos exigem API oficial, certificado, OAuth, mTLS |
| Baixar mensalidade de associado | Domínio `billing` + auditoria |
| Alterar Firestore/Postgres de produção | Risco direto em dados de clientes |
| Expor tokens ou service accounts ao modelo | Viola `docs/security/secrets-policy.md` |
| Substituir adapter de integração | MCP não substitui `IntegrationProvider` |

---

## MCPs permitidos (conceitual)

Alvo em `packages/integrations/src/mcp/` (futuro):

```
docs-server/           # AGENTS.md, architecture, OpenAPI
sandbox-query-server/  # Consultas em sandbox homologado
logs-sanitized-server/ # Logs sem PII e sem tokens
openapi-context-server/# Contratos REST internos
```

**Permitido hoje no Cursor:** plugins já instalados (Vercel, Figma, Notion, Datadog, etc.) desde que:

- não gravem segredos no repo
- não executem ações destrutivas em produção sem confirmação
- dados pessoais sejam redigidos

---

## MCPs proibidos ou desencorajados

- Qualquer MCP que **escreva** em produção sem confirmação humana
- MCP com credenciais de **conta bancária real** embutidas
- MCP que retorne **CPF, CNPJ, e-mail, telefone** em massa
- MCP que faça **push/deploy** automático sem pipeline revisado

---

## Diferença: MCP vs integração bancária real

| Aspecto | MCP de apoio | Integração bancária real |
|---------|--------------|---------------------------|
| Objetivo | Ajudar IA a entender e desenvolver | Movimentar dinheiro, conciliar, cobrar |
| Autenticação | Token de dev, leitura | OAuth, mTLS, certificado A1, API key homologada |
| Onde vive | `packages/integrations/.../mcp/` | `packages/integrations/.../providers/` |
| Idempotência | N/A | Obrigatória em webhooks |
| Auditoria | Logs técnicos sanitizados | `AuditLog` + origem bancária |
| LGPD | Sem PII | Minimização e base legal |

**Regra:**

> Bancos normalmente **não** devem ser operados diretamente por MCP.  
> A integração real deve usar API oficial, webhook, CNAB, OFX, CSV, OAuth, mTLS, certificado ou provedor homologado.  
> MCP deve ser usado para documentação, leitura de logs sanitizados, consultas em sandbox e apoio à IA.

---

## Bancos no roadmap (pesquisa — não implementado)

Status inicial para documentação (Etapa 7):

| Instituição | Autenticação típica | Pix | Boleto | Extrato | Webhook | CNAB |
|-------------|---------------------|-----|--------|---------|---------|------|
| Sicoob | Certificado / API | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Possível |
| Sicredi | Certificado | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Possível |
| Banco do Brasil | OAuth / convênio | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Possível |
| Caixa | Convênio | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Possível |
| Inter | OAuth API | Pesquisar | Pesquisar | Pesquisar | Pesquisar | Avaliar |
| Open Finance | OAuth regulado | Indireto | Indireto | Sim | Variável | N/A |

Detalhamento futuro: `docs/architecture/integrations.md`, `docs/integrations/banking-strategy.md` (Etapa 7).

---

## Configuração no Cursor

- MCPs são configurados nas settings do Cursor / plugins — **não** commitar tokens de MCP no repo.
- Preferir variáveis de ambiente locais ou secrets do IDE.
- Documentar novos MCPs adotados neste arquivo.

---

## Referências

- `AGENTS.md` — princípio 6 (MCPs como apoio)
- `docs/ai/ai-safety.md` — dados e produção
- `docs/architecture/integrations.md` — módulo alvo
