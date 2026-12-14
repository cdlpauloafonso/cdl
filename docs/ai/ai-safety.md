# Segurança para agentes de IA

Regras para Cursor, Claude e qualquer automação que edite ou opere neste repositório.

---

## 1. Dados pessoais (LGPD)

### Não expor publicamente

- CPF, CNPJ completo
- E-mail, telefone, endereço
- Dados de pagamento, boletos, status financeiro
- Currículos e candidaturas
- Lista completa de inscritos em eventos

### Estado atual conhecido (risco)

- Firestore: `campaigns/{id}/inscricoes` com `get, list` públicos — **corrigir em etapa futura**
- Dumps de associados não devem estar no Git — ver Etapa 1

### Ao gerar código ou docs

- Usar dados fictícios em exemplos (`exemplo@local`, `00.000.000/0001-00`)
- Não colar logs de produção com PII no chat ou no repo
- Mensagens de cobrança: consentimento e minimização (futuro módulo billing)

---

## 2. Segredos

- Nunca commitar: `.env`, service accounts, API keys, `JWT_SECRET`
- Nunca imprimir valores reais em relatórios — só nomes de variáveis
- Ver `docs/security/secrets-policy.md`

### Variáveis `NEXT_PUBLIC_*`

Aparecem no bundle do browser. **Apenas** chaves públicas por design (Firebase client, URL da API). Nunca segredos de servidor.

---

## 3. Produção

### Proibido sem autorização explícita

- Deploy Netlify / aaPanel
- Publicar Firestore rules
- Alterar variáveis de ambiente em servidores
- Executar migrações em banco de produção
- Rotacionar ou revogar chaves em painéis externos

### Erros em API

- Não retornar stack trace ao cliente em produção
- Evitar `err.message` cru em 500 (risco atual em `backend/src/index.ts`)

---

## 4. Pagamentos e webhooks

- Confirmação de pagamento **somente no backend**
- Webhook Asaas deve validar token — tornar obrigatório em produção (pendência C3)
- Idempotência em processamento de webhook (evitar dupla baixa)
- Frontend apenas inicia fluxo e exibe status retornado pela API

---

## 5. Firestore

- Cliente (browser) não deve ser única barreira para dados sensíveis
- Regras em `firestore.rules` **e** `firebase/firestore.rules` devem permanecer alinhadas
- Writes críticos: Admin SDK no backend (`create-event-inscription`, webhooks)

---

## 6. Comandos destrutivos

Confirmar com humano antes de:

```bash
git push --force
git reset --hard
rm -rf em pastas amplas
prisma migrate em produção
firebase deploy (rules/functions)
```

---

## 7. Commits e push

**Somente quando o responsável pedir e autorizar.**

Antes de commit sugerido pelo agente:

- [ ] `git status` sem `.env` real
- [ ] Sem JSON com PII
- [ ] Mensagem de commit descreve o porquê

---

## 8. Testes e dados

- Usar sandbox Asaas e Resend
- Mailpit/local para e-mail (futuro Docker — Etapa 5)
- Não enviar certificados reais para e-mails de teste sem consentimento

---

## 9. Incidentes

Se o agente detectar segredo commitado:

1. Alertar o responsável **sem** colar o valor
2. Indicar arquivo e tipo
3. Recomendar rotação imediata
4. Não tentar "consertar" histórico Git sozinho

---

## 10. Checklist rápido para IA

Antes de merge/commit (quando autorizado):

- [ ] LGPD: sem PII desnecessária em rotas públicas novas
- [ ] Segredos fora do repo
- [ ] Lógica financeira no backend
- [ ] `tenantId` considerado em modelo novo (quando aplicável)
- [ ] Documentação atualizada se decisão arquitetural
- [ ] Legado CDL continua funcionando
