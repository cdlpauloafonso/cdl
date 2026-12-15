# SPC final fix wave — relatório

**Data:** 2026-12-15  
**Escopo:** Critical/Important da revisão final do branch `feature/spc-consulta-balcao`

## Findings corrigidos

### 1. Critical — cash antes do status
- `payConsultation` exige `paymentStatus === 'pendente'` (ou retorno idempotente se já `pago`).
- `markPaid` roda **antes** de `createCashEntry`; em dinheiro, `setConsultationCashEntryId` só após caixa criado.
- Falha em `markPaid` → sem lançamento de caixa; webhook já `pago` → sem novo cash.

### 2. Critical — cancelar PIX em dinheiro/cartão
- Antes de `markPaid` para `dinheiro` ou `cartao_maquina`, chama `cancelSpcPixCharge` quando `pixExternalId` está definido.

### 3. Important — UI PIX fallback + histórico
- Componente `SpcPendingPaymentActions`: Gerar PIX, **Confirmar PIX** (`POST /pay` com `method: 'pix'`), dinheiro, cartão, cortesia, cancelar.
- Usado no balcão (sessão com JSON completo) e no histórico (somente resumo).

## Testes

- `npm run test:spc` (CDL worktree): **45 passed**
- `npm run test:spc` (Converge): **45 passed**

Novos/ajustados em `consultation-payment.test.ts`:
- sem cash se não pendente
- cash só após markPaid
- sem cash se markPaid falha
- idempotente pago (webhook) sem cash
- cancel PIX em dinheiro
- pay method pix manual

## Commits (local, sem push)

| Repo | Mensagem | Hash |
|------|----------|------|
| CDL worktree | `fix(spc): cash after markPaid and cancel pix on other methods` | `b808ba98fcec2cca52fc0c19a3e949e477560abc` |
| Converge | `fix(spc): mirror cash/pix payment safety` | `50801f67b241a0fc5ffa9fa8677e737eccd83b7a` |

## Arquivos alterados

**Backend (ambos):**
- `backend/src/lib/spc/consultation-payment.ts`
- `backend/src/lib/spc/consultation-payment.test.ts`
- `backend/src/lib/spc/consultations-repository.ts` (`setConsultationCashEntryId`)

**Frontend (ambos):**
- `frontend/src/components/admin/spc/SpcPendingPaymentActions.tsx` (novo)
- `frontend/src/app/admin/consultas-spc/page.tsx`
- `frontend/src/app/admin/consultas-spc/historico/page.tsx`

## Riscos / pendências

- Janela curta: consulta já `pago` sem `cashEntryId` (ex. PIX webhook) e depois tentativa manual em dinheiro retorna idempotente — **não** cria caixa retroativo (comportamento intencional).
- `setConsultationCashEntryId` após `markPaid` não é transação única com Firestore cash; falha pós-`markPaid` deixaria consulta paga sem `cashEntryId` (raro; retry manual ou suporte).
- Histórico: erro de pagamento compartilhado em uma única `rowActionError` (UX menor).