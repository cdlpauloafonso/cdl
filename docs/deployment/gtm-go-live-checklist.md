# Checklist go-live GTM (piloto CDL)

**Plano:** [../superpowers/plans/2026-12-12-gtm-comercial.md](../superpowers/plans/2026-12-12-gtm-comercial.md)  
**Spec:** [../superpowers/specs/2026-12-11-gtm-comercial-design.md](../superpowers/specs/2026-12-11-gtm-comercial-design.md)  
**Tenant piloto:** `cdl-paulo-afonso`  
**Verificação pré-prod:** [relatorio-verificacao-pre-producao-2026-12-14.md](./relatorio-verificacao-pre-producao-2026-12-14.md)

**Publicação frontend (2026-12-14):** produção (`www.cdlpauloafonso.com`) = Vercel projeto **`convergegestao`**, linked a `elislecio1/convergegestao.com.br`. Último deploy READY com o visual admin do Cássio (`870449a`). O monorepo `cdlpauloafonso/cdl` é espelho/trabalho do tenant; publicar FE exige merge/port no repo Converge (ou religar o projeto Vercel ao `cdl`).

Execute na ordem. Passos destrutivos exigem autorização explícita do responsável.

---

## GTM-1 — Fechar o mês (O1, O2, O3)

- [ ] `cd backend && npx prisma db push` contra `DATABASE_URL` de **produção**
- [ ] `node scripts/backfill-tenant-integrations.mjs` (sem `--dry-run`) no Firestore prod
- [ ] `node scripts/grant-tenant-admin.js --tenant=cdl-paulo-afonso <email-admin>`
- [ ] Publicar `firestore.rules` e `firebase/firestore.rules` (manter iguais)
- [ ] Env prod: `DEFAULT_TENANT_ID`, `NEXT_PUBLIC_TENANT_ID`, `NEXT_PUBLIC_API_URL`, Asaas, Resend, `DATABASE_URL`
- [ ] Redeploy API (aaPanel/PM2) + frontend (**Vercel** — projeto `convergegestao`, domínios `www.cdlpauloafonso.com` / `cdlpauloafonso.com`)
  - **Atenção:** o site público/admin em produção hoje sai do repo GitHub `elislecio1/convergegestao.com.br` (deploy Vercel `convergegestao`), **não** do repo `cdlpauloafonso/cdl`. Push só no `cdl` **não** publica o frontend.
- [ ] `npm run sync:memberships -- --dry-run` → depois sem dry-run
- [ ] `npm run billing:generate -- --dry-run` → depois sem dry-run
- [ ] Webhook Asaas billing testado (sandbox → prod) — namespace separado de inscrição
- [ ] Smoke UI: `/admin/billing/invoices` — prévia da competência (O3) carrega contadores
- [ ] Smoke: emitir Pix/boleto → webhook → fatura `paid`
- [ ] Smoke: baixa manual auditada

## GTM-2 — Inadimplência (O7, O8, O9, O10)

- [ ] Cron diário: `npm run billing:collections` (PM2/aaPanel) no tenant piloto
- [ ] Smoke: fatura `overdue` → régua envia **e-mail** com link `/pagar`
- [ ] Smoke: `/pagar?t=…` abre pagamento
- [ ] Smoke: timeline na fatura (`collections-timeline`)
- [ ] Smoke: `/admin/billing/inadimplencia` lista totais + export CSV (O8)
- [ ] WhatsApp: best-effort se ComunicaChat configurado (não bloqueia go-live)

## Demo 15 minutos (script)

1. Abrir admin → Faturas → mostrar prévia (Não faturada / Aberta / Paga).
2. Gerar faturas da competência (ou mostrar já geradas).
3. Emitir cobrança Pix/boleto em uma fatura `open`.
4. Simular/confirmar pagamento (webhook ou baixa manual).
5. Abrir Inadimplência → totais → Exportar CSV → Rodar régua.
6. Abrir link `/pagar` do e-mail (ou token de teste).
7. (Opcional) Livro caixa legado `/admin/livro-caixa` — não bloqueia venda.

## Critério §5.1 do mapa

Marcar em [mapa-oportunidades.md](../implementation/mapa-oportunidades.md) quando todos os itens obrigatórios da primeira venda estiverem verdes.
