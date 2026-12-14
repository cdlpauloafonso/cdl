# Política de segredos e variáveis de ambiente

**Última atualização:** 2026-07-04  
**Aplica-se a:** repositório `cdl` (frontend Next.js + backend Express)

---

## 1. Regra de ouro

**Nunca commitar segredos reais** no Git — nem em código, nem em JSON de importação, nem em screenshots, nem em issues/PRs.

Segredos incluem (lista não exaustiva):

- chaves de API (Asaas, Resend, ImgBB, SMTP)
- `JWT_SECRET`
- `FIREBASE_SERVICE_ACCOUNT_JSON` (JSON completo da service account)
- tokens de webhook (`ASAAS_WEBHOOK_TOKEN`)
- senhas de banco (`DATABASE_URL` com credenciais reais)
- dumps com dados pessoais (associados, inscrições, currículos)
- certificados `.pem` / `.key`

---

## 2. Arquivos permitidos no repositório

| Arquivo | Conteúdo |
|---------|----------|
| `.env.example` | Placeholders e documentação |
| `backend/.env.example` | Variáveis do backend (desenvolvimento) |
| `backend/.env.production.example` | Modelo de produção |
| `backend/.env_api.example` | Modelo mínimo para aaPanel |
| `frontend/.env.example` | Variáveis públicas/privadas do Next |
| `scripts/*-import.example.json` | Amostras **anonimizadas** |

---

## 3. Arquivos que devem existir só localmente

| Arquivo | Onde criar |
|---------|------------|
| `backend/.env` | Desenvolvimento local / servidor |
| `backend/.env_api` | Cópia local de referência (não versionar) |
| `frontend/.env.local` | Desenvolvimento Next.js |
| `scripts/associados-import.json` | Importação real (ignorado pelo Git) |
| `firebase-service-account*.json` | Credencial Firebase (ignorado) |

O `.gitignore` na raiz, em `frontend/` e `backend/` bloqueia esses padrões.

---

## 4. Como configurar ambiente local

### Backend

```bash
cd backend
cp .env.example .env
# Edite .env: JWT_SECRET, DATABASE_URL, FIREBASE_SERVICE_ACCOUNT_JSON, etc.
npm install
npx prisma generate
npm run dev
```

### Frontend

```bash
cd frontend
cp .env.example .env.local
# Edite NEXT_PUBLIC_API_URL se necessário
npm install
npm run dev
```

### Produção (aaPanel — API)

```bash
cd backend
cp .env_api.example .env
chmod 600 .env
# Preencha JWT_SECRET e FIREBASE_SERVICE_ACCOUNT_JSON
```

---

## 5. Variáveis por categoria

### Backend — obrigatórias para funcionalidades críticas

| Variável | Uso |
|----------|-----|
| `JWT_SECRET` | Auth CMS legado (Postgres) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Inscrições, webhooks, integrações Firestore |
| `ASAAS_API_KEY` / Firestore `integrations/asaas` | Pagamentos |
| `ASAAS_WEBHOOK_TOKEN` | Validação de webhook (obrigatório em produção) |
| `RESEND_API_KEY_*` / Firestore `integrations/resend` | Certificados por e-mail |

### Backend — opcionais

| Variável | Uso |
|----------|-----|
| `DATABASE_URL` | CMS Prisma (páginas, notícias) |
| `SMTP_*` | Formulário de contato |
| `MOBILE_WEBVIEW_TOKEN` | App credenciamento `/m/` |
| `FRONTEND_URL` | CORS |

### Frontend — públicas (prefixo `NEXT_PUBLIC_`)

| Variável | Uso |
|----------|-----|
| `NEXT_PUBLIC_API_URL` | URL da API |
| `NEXT_PUBLIC_SITE_URL` | URL do site |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | Botão WhatsApp |
| `NEXT_PUBLIC_IMGBB_KEY` | Upload de imagens |
| `NEXT_PUBLIC_MOBILE_WEBVIEW_TOKEN` | WebView mobile |

> Variáveis `NEXT_PUBLIC_*` aparecem no bundle do browser. **Não** colocar segredos de servidor nelas.

---

## 6. Onde configurar produção

| Ambiente | Onde configurar |
|----------|-----------------|
| Site (Netlify) | Painel Netlify → Environment variables + `netlify.toml` |
| API (aaPanel) | `backend/.env` no servidor (PM2) |
| Firebase | Console Firebase → regras, índices, service accounts |
| Asaas | Painel Asaas + Admin → Configurações → APIs |
| Resend | Painel Resend + Admin → Configurações → APIs |

**Nunca** gravar valores de produção no repositório.

---

## 7. Rotação de chaves

Se um segredo foi exposto (commit acidental, log, print):

1. **Revogar/rotacionar imediatamente** no provedor (Asaas, Resend, Firebase, JWT).
2. Atualizar `.env` no servidor e variáveis do Netlify.
3. Reiniciar PM2 / redeploy.
4. Se foi commitado no Git: remover do histórico (com cuidado) ou considerar o segredo comprometido permanentemente.
5. Registrar incidente internamente (data, variável, ação tomada).

---

## 8. Dados pessoais (LGPD)

- Não versionar dumps de associados, inscrições ou currículos.
- Usar `scripts/associados-import.example.json` como referência de formato.
- Importações reais: arquivo local ignorado pelo Git ou storage seguro fora do repo.

---

## 9. Checklist antes de commit

- [ ] Nenhum arquivo `.env` real no `git status`
- [ ] Nenhum JSON com CPF/CNPJ/e-mail real de terceiros
- [ ] Nenhum `serviceAccount*.json`
- [ ] Apenas placeholders em `*.example`
- [ ] Logs e builds (`dist/`, `.next/`) fora do staging

---

## 10. Responsável

Dúvidas sobre qual variável usar: consultar `backend/.env.example`, `frontend/.env.example` e a Etapa 0 em `docs/implementation/00-auditoria-inicial.md`.
