# Task 7 — PIX create + webhooks (relatório)

**Data:** 2026-12-15  
**Branch:** `feature/spc-consulta-balcao`  
**Commit:** `7320024` — `feat(spc): pix charge and webhook settle`

## O que foi feito

- Referência externa `cdl:spc:{consultationId}` (`buildSpcExternalReference`, `parseSpcExternalReference`) em `backend/src/lib/asaas/types.ts`.
- `createSpcPixCharge`: provedor **Asaas se habilitado**, senão **Sicoob**; persiste `pixExternalId` + `pixIdempotencyKey`; reutiliza cobrança pendente.
- `POST /api/admin/spc/consultations/:id/pix` retorna QR/copia-e-cola.
- Webhook Asaas: rota `cdl:spc:` → `handleSpcAsaasWebhookPayload` → `markPaid` com método `pix` (idempotente).
- Webhook Sicoob Pix: txid sem charge de mensalidade tenta baixa SPC.
- `cancelSpcPixCharge`: DELETE Asaas; PATCH status Sicoob quando idempotency indica `sicoob:`.

## Arquivos criados

- `backend/src/lib/spc/pix-payment.test.ts`
- `backend/src/lib/asaas/webhook-dispatcher.test.ts`

## Arquivos alterados

- `backend/src/lib/asaas/types.ts`
- `backend/src/lib/asaas/webhook-dispatcher.ts`
- `backend/src/lib/sicoob/webhook-dispatcher.ts`
- `backend/src/lib/spc/pix-payment.ts`
- `backend/src/lib/spc/consultations-repository.ts`
- `backend/src/routes/spc.ts`

## Testes

```bash
cd backend && npm run test:spc
cd backend && npx tsx --test src/lib/asaas/webhook-dispatcher.test.ts
cd backend && npm run build
```

## Riscos / pendências

- Webhook Sicoob para SPC não usa `claimBillingWebhookEvent` (dedupe só via `markPaid` idempotente).
- Cancelamento Sicoob PIX depende de PATCH Bacen aceito pelo ambiente Sicoob — falhas só logam warning.
- `receivedCents` no webhook Asaas usa `payment.value` quando presente; caso contrário `salePriceCents`.
- Sem teste de integração real com gateways (sandbox manual).

## Como testar (manual)

1. Criar consulta balcão pendente.
2. `POST .../consultations/{id}/pix` com admin auth + tenant.
3. Pagar PIX no sandbox; webhook deve marcar `pago` / método `pix`.
4. Cortesia/cancel com `pixExternalId` deve chamar cancel no gateway.