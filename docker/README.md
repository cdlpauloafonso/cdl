# Docker — ambiente local

Stack de desenvolvimento para a plataforma CDL (monorepo).

## Serviços

| Serviço | Imagem | Porta(s) | Uso |
|---------|--------|----------|-----|
| **postgres** | postgres:16-alpine | 5432 | CMS Prisma (`DATABASE_URL`) |
| **redis** | redis:7-alpine | 6379 | Filas/cache (`REDIS_URL`) — worker futuro |
| **mailpit** | axllent/mailpit | 8025 (UI), 1025 (SMTP) | E-mails de teste |
| **minio** | minio/minio | 9000 (API), 9001 (console) | Storage S3-compatível |
| **minio-init** | minio/mc | — | Cria bucket `cdl-local` |

## Subir / parar

Na **raiz do repositório** (`cdl/`):

```bash
docker compose up -d
docker compose ps
docker compose logs -f mailpit
docker compose down          # parar
docker compose down -v       # parar e apagar volumes (cuidado)
```

## URLs locais

- Mailpit (caixa de entrada): http://localhost:8025
- MinIO console: http://localhost:9001 — usuário `minioadmin`, senha `minioadmin_local`
- Postgres: `localhost:5432` — ver `docker/.env.example`
- Redis: `localhost:6379`

## Configurar o backend

1. `cp backend/.env.example backend/.env` (se necessário)
2. Copiar variáveis de `backend/.env.docker.example` para `backend/.env`
3. `cd backend && npx prisma db push && npm run dev`

## Configurar o frontend

```bash
cd frontend
cp .env.example .env.local
# NEXT_PUBLIC_API_URL=http://localhost:4000
npm run dev
```

Ou na raiz: `npm run dev:web` e `npm run dev:api`.

## O que o Docker **não** substitui

- **Firestore / Firebase Auth** — eventos, inscrições e admin ainda usam projeto Firebase (`sitecdl`). Configure `FIREBASE_SERVICE_ACCOUNT_JSON` no `.env` do backend.
- **Asaas / Resend** — use sandbox e chaves em `.env` ou admin APIs.

## Arquivos

| Arquivo | Descrição |
|---------|-------------|
| `../docker-compose.yml` | Definição dos serviços |
| `.env.example` | Credenciais padrão do compose |
| `../backend/.env.docker.example` | Overlay para `backend/.env` |
| `../docs/deployment/local-development.md` | Guia completo |

## Requisitos

- Docker Desktop ou Docker Engine + Compose v2
- Portas 5432, 6379, 8025, 1025, 9000, 9001 livres no host

## Windows

Use Docker Desktop com WSL2. Comandos idênticos no PowerShell.

## Produção

**Não** use este compose em produção. Deploy: Netlify (web) + aaPanel (API).
