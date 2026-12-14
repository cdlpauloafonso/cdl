# Etapa 5 — Docker e ambiente local de desenvolvimento

**Data:** 2026-07-04  
**Status:** concluída (alterações locais — **sem commit/push**, aguardando autorização)

---

## 1. Objetivo

Ambiente local previsível com Postgres, Redis, Mailpit e MinIO, documentado para desenvolvedores e agentes de IA.

---

## 2. Arquivos criados

| Arquivo | Descrição |
|---------|-----------|
| `docker-compose.yml` | Stack: postgres, redis, mailpit, minio, minio-init |
| `docker/.env.example` | Credenciais padrão do compose |
| `backend/.env.docker.example` | Overlay de variáveis para `backend/.env` |
| `docs/deployment/local-development.md` | Guia completo de desenvolvimento local |

---

## 3. Arquivos alterados

| Arquivo | Alteração |
|---------|-----------|
| `docker/README.md` | Expandido com tabelas, comandos e URLs |

---

## 4. Serviços e portas

| Serviço | Porta | Variável principal |
|---------|-------|-------------------|
| PostgreSQL | 5432 | `DATABASE_URL` |
| Redis | 6379 | `REDIS_URL` |
| Mailpit UI | 8025 | — |
| Mailpit SMTP | 1025 | `SMTP_HOST` / `SMTP_PORT` |
| MinIO API | 9000 | `STORAGE_ENDPOINT` |
| MinIO Console | 9001 | — |

Bucket padrão: `cdl-local`

---

## 5. Decisões

1. **Compose na raiz** (`docker-compose.yml`) — convenção padrão; `docker/` mantém docs e `.env.example`.
2. **Postgres 16** — alinhado a versões atuais; DB `cdl_platform`, user `cdl`.
3. **Redis** — sem consumidor no código legado ainda; prepara `apps/worker`.
4. **MinIO healthcheck removido** — imagem `minio/minio` não inclui `mc` no PATH; evita falhas falsas.
5. **Firestore fora do Docker** — documentado explicitamente; eventos continuam no Firebase.
6. **`STORAGE_*`** — documentadas para futuro; uploads atuais usam `UPLOAD_DIR`.

---

## 6. O que não foi feito

- Integrar Redis/MinIO no código backend
- `docker-compose` para apps Node (api/web rodam no host)
- Commit ou push
- Alterar deploy produção
- Etapa 6 (multi-tenant schema)

---

## 7. Como testar

```bash
cd cdl
docker compose config    # validar YAML
docker compose up -d
docker compose ps

# Postgres
docker exec cdl-postgres pg_isready -U cdl -d cdl_platform

# Redis
docker exec cdl-redis redis-cli ping

# Backend (após .env)
cd backend && npx prisma db push && npm run dev
```

Mailpit: http://localhost:8025  
MinIO: http://localhost:9001

---

## 8. Checklist — Etapa 5

- [x] `docker-compose.yml`
- [x] `docker/README.md`
- [x] `docs/deployment/local-development.md`
- [x] Variáveis documentadas (`DATABASE_URL`, `REDIS_URL`, `STORAGE_*`, `MAIL_*`, `APP_URL`, `API_URL`)
- [x] `backend/.env.docker.example`
- [x] Legado npm (`dev:web`, `dev:api`) documentado
- [x] pnpm futuro mencionado
- [ ] Commit (aguardando autorização)

---

## 9. Próxima etapa

**Etapa 6 — Modelo base multi-tenant**

- `docs/architecture/data-model.md`
- `docs/architecture/tenant-resolution.md`
- `docs/architecture/roles-permissions.md`
- Rascunho Prisma (se seguro) — **sem migrar dados**

Aguardar validação humana.
