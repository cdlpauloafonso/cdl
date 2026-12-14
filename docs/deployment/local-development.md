# Desenvolvimento local

Guia para rodar a plataforma CDL no seu computador com Docker + Node.js.

**Última atualização:** 2026-12-14

---

## 1. Visão geral

| Camada | Local | Produção |
|--------|-------|----------|
| Frontend | `npm run dev` → :3000 | **Vercel** projeto `convergegestao` (domínios CDL; código deployado a partir de `convergegestao.com.br`) |
| API | `npm run dev` → :4000 | aaPanel PM2 (`backend/`) |
| Postgres CMS | Docker :5432 | Servidor / desabilitado |
| Firestore | Firebase `sitecdl` | Mesmo projeto (cuidado com dados) |
| E-mail teste | Mailpit :8025 | Resend / SMTP real |
| Arquivos | MinIO :9000 | Uploads locais / futuro S3 |

---

## 2. Pré-requisitos

- **Node.js 18+** (recomendado 20 LTS)
- **npm** (legado atual) ou **pnpm** (futuro monorepo)
- **Docker Desktop** (Windows/macOS) ou Docker Engine + Compose v2 (Linux)
- Conta/credenciais **Firebase** para funcionalidades de eventos e admin
- (Opcional) Chaves **Asaas sandbox** e **Resend** para pagamentos e certificados

---

## 3. Subir infraestrutura Docker

Na raiz do repositório:

```bash
cd cdl
docker compose up -d
docker compose ps
```

Serviços: Postgres, Redis, Mailpit, MinIO (+ init do bucket `cdl-local`).

Parar:

```bash
docker compose down
```

Apagar dados locais (volumes):

```bash
docker compose down -v
```

Detalhes: [docker/README.md](../../docker/README.md)

---

## 4. Variáveis de ambiente

### Infraestrutura Docker

| Variável | Valor local (padrão) |
|----------|----------------------|
| `DATABASE_URL` | `postgresql://cdl:cdl_local_dev@localhost:5432/cdl_platform` |
| `REDIS_URL` | `redis://localhost:6379` |
| `MAIL_HOST` / SMTP | `localhost` |
| `MAIL_PORT` / SMTP | `1025` |
| `STORAGE_ENDPOINT` | `http://localhost:9000` |
| `STORAGE_ACCESS_KEY` | `minioadmin` |
| `STORAGE_SECRET_KEY` | `minioadmin_local` |
| `STORAGE_BUCKET` | `cdl-local` |

### Aplicação

| Variável | Valor local |
|----------|-------------|
| `APP_URL` | `http://localhost:3000` |
| `API_URL` | `http://localhost:4000` |
| `FRONTEND_URL` | `http://localhost:3000` |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` (em `frontend/.env.local`) |

Arquivo pronto para copiar: **`backend/.env.docker.example`**

---

## 5. Backend (API)

```bash
cd backend
cp .env.example .env
# Mescle variáveis de .env.docker.example no .env

npm install
npx prisma generate
npx prisma db push    # cria tabelas no Postgres Docker
npm run db:seed       # opcional — dados CMS de exemplo
npm run dev           # http://localhost:4000
```

### Mínimo para API responder

- `JWT_SECRET` (qualquer string longa em dev)
- `DATABASE_URL` apontando para Postgres Docker

### Para eventos / inscrições / admin Firestore

- `FIREBASE_SERVICE_ACCOUNT_JSON` — JSON da service account em uma linha

Sem Firebase: rotas CMS Prisma podem funcionar; eventos e inscrições **não**.

---

## 6. Frontend (site + admin)

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev           # http://localhost:3000
```

Admin: `/admin/login` — usuário Firebase com claim ou doc `/admins/{uid}`.

---

## 7. Scripts na raiz do monorepo

```bash
cd cdl

# Terminais separados (recomendado)
npm run dev:api
npm run dev:web

# Build
npm run build:api
npm run build:web

# Typecheck
npm run typecheck
```

### Com pnpm (futuro)

```bash
corepack enable
pnpm install          # quando migrar lockfile para raiz
docker compose up -d
pnpm dev              # quando script unificado existir
```

Hoje o legado usa **npm por app** (`frontend/`, `backend/`).

---

## 8. Testar e-mail (Mailpit)

1. Configure no `backend/.env`:
   ```
   SMTP_HOST=localhost
   SMTP_PORT=1025
   SMTP_USER=
   SMTP_PASS=
   ```
2. Dispare formulário de contato ou rota que use Nodemailer.
3. Abra http://localhost:8025 — mensagens aparecem na UI.

Certificados em dev: preferir **Resend sandbox** ou desabilitar `CERTIFICATE_EMAIL_ENABLED=false`.

---

## 9. Testar storage (MinIO)

- Console: http://localhost:9001 (`minioadmin` / `minioadmin_local`)
- Bucket: `cdl-local` (criado por `minio-init`)

Variáveis `STORAGE_*` estão documentadas para o **módulo futuro**; uploads atuais usam `UPLOAD_DIR=./uploads` no backend.

---

## 10. Redis

Usado na **roadmap** (`apps/worker`): filas de webhook, cobrança, envio em lote.

Nenhum código legado obrigatório consome `REDIS_URL` ainda — subir o container prepara o ambiente.

---

## 11. Fluxos por módulo

| Módulo | Funciona local sem Firebase? |
|--------|------------------------------|
| CMS (páginas, notícias) | Sim — com Postgres Docker |
| Eventos / inscrições | Não — Firestore + API Admin |
| Pagamento Asaas | Parcial — precisa chaves sandbox + Firebase |
| Certificados Resend | Parcial — chave Resend + Firebase |
| Associados Firestore | Não — cliente Firestore |

---

## 12. Problemas comuns

### Porta 5432 em uso

Outro Postgres no host. Pare o serviço local ou altere a porta no `docker-compose.yml` (ex.: `5433:5432`) e ajuste `DATABASE_URL`.

### `FIREBASE_ADMIN_NOT_CONFIGURED`

Defina `FIREBASE_SERVICE_ACCOUNT_JSON` no `backend/.env`.

### Frontend não acha API

`NEXT_PUBLIC_API_URL=http://localhost:4000` em `frontend/.env.local` e reinicie `npm run dev`.

### Prisma drift

```bash
cd backend && npx prisma db push
```

Migrações versionadas: pendência conhecida (ver auditoria Etapa 0).

### Docker não inicia no Windows

Verifique WSL2 e Docker Desktop em execução.

---

## 13. Segurança em dev

- Não use credenciais de **produção** no `.env` local.
- `backend/.env.docker.example` contém apenas senhas de desenvolvimento.
- Nunca commitar `.env` — ver [secrets-policy.md](../security/secrets-policy.md).

---

## 14. Referências

- [docker/README.md](../../docker/README.md)
- [monorepo-migration-plan.md](../architecture/monorepo-migration-plan.md)
- [backend/.env.example](../../backend/.env.example)
- [backend/.env.docker.example](../../backend/.env.docker.example)
- [frontend/.env.example](../../frontend/.env.example)
