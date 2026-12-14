# Integrações — Arquitetura e estado atual

Módulo alvo: **Integrações e Interações** — concentrar APIs externas, webhooks, mensageria, arquivos bancários e automações.

**Hoje:** integrações implementadas de forma **dispersa** em rotas Express e Firestore `integrations/{id}`.

---

## Princípios

1. **Nenhuma integração bancária no frontend.**
2. **Adapter/provider** por provedor (`AsaasProvider`, `ResendProvider`, …).
3. **Webhooks idempotentes** com log sanitizado e retries.
4. **Credenciais** em Firestore (Admin SDK only) ou secrets do servidor — nunca no cliente.
5. **MCP** apenas para apoio à IA — ver `docs/ai/mcp.md`.

---

## Mapa atual → alvo

| Integração | Estado | Local atual | Alvo |
|------------|--------|-------------|------|
| **Asaas** | 🟢 Produção | `backend/src/routes/asaas.ts`, `lib/asaas/` | `providers/asaas/` |
| **Resend** | 🟢 Produção | `backend/src/routes/resend-integration.ts`, `lib/certificate-email/` | `providers/resend/` |
| **Firebase** | 🟢 Infra | Admin SDK, rules | Infra (não provider de negócio) |
| **SMTP/Nodemailer** | 🟡 Contato | `.env` SMTP_* | `providers/email/smtp` |
| **ImgBB** | 🟢 Upload admin | `NEXT_PUBLIC_IMGBB_KEY` | Migrar para upload tenant-aware |
| **WhatsApp** | 🟡 Link apenas | `NEXT_PUBLIC_WHATSAPP_NUMBER` | `providers/whatsapp/` (Business API) |
| **Sicoob, Sicredi, BB, Caixa, Inter** | ⚪ | — | `providers/*` + CNAB/OFX |
| **Open Finance** | ⚪ | — | Pesquisa Etapa 7 |

---

## Firestore `integrations/`

Regra atual: **read/write negado** para cliente — apenas Admin SDK.

Documentos conhecidos:

- `integrations/asaas` — apiKey sandbox/produção, webhookToken, environment
- `integrations/resend` — api keys, from addresses, environment

**Multi-tenant futuro:** `tenantId` no documento ou subcoleção por tenant.

---

## Asaas

### Endpoints (backend)

| Método | Rota | Auth |
|--------|------|------|
| GET/PUT | `/api/asaas/integration` | Admin Firebase |
| POST | `/api/asaas/integration/test` | Admin |
| POST | `/api/asaas/inscription-payment/*` | Público (inscrição) |
| POST | `/api/asaas/webhook` | Token header (se configurado) |

### Fluxo webhook

```
Asaas → POST /api/asaas/webhook
     → Valida asaas-access-token (se webhookToken set)
     → handleAsaasWebhookPayload
     → Atualiza inscrição Firestore
```

**Pendência:** rejeitar webhook se token não configurado em produção.

### Config

- Env: `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`, `ASAAS_ENV`
- Firestore sobrescreve quando admin salva em Configurações → APIs

---

## Resend

### Endpoints

| Método | Rota | Auth |
|--------|------|------|
| GET/PUT | `/api/resend/integration` | Admin |
| POST | `/api/resend/integration/test` | Admin |
| — | Envio via `/api/events/.../certificates/...` | Admin |

### Config

- Env: `RESEND_API_KEY_*`, `RESEND_FROM_*`, `CERTIFICATE_EMAIL_*`
- Firestore `integrations/resend` + effective-config merge

---

## Webhooks (padrão alvo)

```typescript
// Conceitual — Etapa 7
interface WebhookHandler {
  provider: string;
  validateSignature(req: Request): boolean;
  handle(payload: unknown, ctx: { tenantId: string }): Promise<void>;
  idempotencyKey(payload: unknown): string;
}
```

Eventos alvo:

- pagamento confirmado / vencido / cancelado
- mensagem entregue / falhou
- retorno bancário / Pix

Documentação futura: `docs/integrations/webhooks.md`

---

## Mensageria e interações (alvo)

| Canal | Uso |
|-------|-----|
| E-mail | Certificados, cobrança, comunicados |
| WhatsApp | Lembretes, inadimplência, confirmação inscrição |
| SMS | Opcional |
| Portal / push | Notificações internas ao associado |

Todas passam por fila/worker (`apps/worker` futuro) com consentimento LGPD.

---

## Arquivos bancários (alvo)

| Formato | Uso |
|---------|-----|
| CNAB 240/400 | Remessa/retorno boleto |
| OFX / CSV | Conciliação extrato |
| API bancária | Pix, saldo, webhook |

Provider: `ReconciliationProvider` — match com confiança auditável.

---

## Estrutura de pastas alvo

```
packages/integrations/
  src/
    core/
      integration-provider.ts
      webhook-handler.ts
      integration-log.ts
      retry-policy.ts
      idempotency.ts
    providers/
      asaas/
      resend/
      whatsapp/
      sicoob/
      ...
    mcp/
      docs-server/
      sandbox-query-server/
      logs-sanitized-server/

apps/api/src/modules/integrations-interactions/
  routes/
  services/
  repositories/
  schemas/
```

**Etapa 7:** criar estrutura e interfaces sem implementar bancos reais.

---

## Interfaces base (alvo)

```typescript
interface IntegrationProvider {
  readonly id: string;
  isConfigured(tenantId: string): Promise<boolean>;
  healthCheck(tenantId: string): Promise<{ ok: boolean; message?: string }>;
}

interface MessageProvider {
  send(params: SendMessageParams): Promise<SendMessageResult>;
}

interface BankingProvider {
  // Pix, boleto, extrato — por banco
}

interface ReconciliationProvider {
  importFile(file: Buffer, format: 'ofx' | 'csv' | 'cnab'): Promise<ReconciliationBatch>;
}
```

---

## Segurança

- Não logar tokens nem payloads com PII completos
- Rate limit em rotas públicas que disparam integração
- Sandbox vs production explícito por tenant
- Rotação de chaves documentada em `docs/security/secrets-policy.md`

---

## Referências

- `docs/ai/mcp.md`
- `docs/architecture/modules.md` §9
- `backend/.env.example`
- `frontend/src/app/admin/configuracoes/apis/page.tsx`
