# Etapa 0 — Auditoria inicial e mapa de segurança

**Data:** 2026-07-04  
**Commit analisado:** `0141947` (`feat(certificados): ocultar editor de e-mail e permitir reenvio do certificado.`)  
**Escopo:** diagnóstico somente leitura — nenhum código de produção foi alterado nesta etapa.

---

## 1. Resumo do estado atual

O repositório `cdl` é um **monorepo informal** com duas aplicações principais:

| App | Pasta | Stack | Papel |
|-----|-------|-------|-------|
| Frontend | `frontend/` | Next.js 15, React 19, TypeScript, Tailwind, Firebase Client SDK | Site institucional, admin, eventos, inscrições, credenciamento, certificados |
| Backend | `backend/` | Express 4, TypeScript, Prisma, Firebase Admin SDK | API REST: CMS legado (Postgres), Asaas, Resend, inscrições públicas, credenciamento, certificados |

**Deploy atual (produção):**

- **Frontend:** Netlify — static export (`output: 'export'`), domínio `www.cdlpauloafonso.com`
- **Backend:** aaPanel + PM2 + Nginx — `apiassas.cdlpauloafonso.com` (porta interna 4000)
- **Banco operacional principal (dinâmico):** Firebase Firestore — projeto `sitecdl`
- **Banco legado (CMS):** PostgreSQL via Prisma — páginas, notícias, diretoria, serviços, contato

**Modelo de dados híbrido:**

- Firestore concentra o que é crítico e em evolução: campanhas/eventos, inscrições, associados, integrações (Asaas/Resend), currículos, vagas, configurações do site.
- Postgres/Prisma permanece para rotas CMS clássicas (`/api/pages`, `/api/news`, etc.) com autenticação JWT própria.

**Autenticação dupla (legado + atual):**

1. **Admin moderno:** Firebase Auth + claim `admin` ou documento `/admins/{uid}` → token em `localStorage` (`cdl_admin_token`)
2. **CMS legado:** JWT (`/api/auth/login`) + tabela `User` no Postgres via `authMiddleware`

**Integrações ativas:**

| Integração | Onde | Observação |
|------------|------|------------|
| Asaas | `backend/src/routes/asaas.ts`, Firestore `integrations/asaas` | Pagamentos de inscrição, webhook |
| Resend | `backend/src/routes/resend-integration.ts`, Firestore `integrations/resend` | Envio de certificados por e-mail |
| Firebase | Cliente (`frontend/src/lib/firebase.ts`) + Admin SDK (backend) | Auth, Firestore, regras de segurança |
| ImgBB | `NEXT_PUBLIC_IMGBB_KEY` no frontend | Upload de imagens no admin |
| SMTP/Nodemailer | Backend `.env` | Contato/formulários (não certificados) |

**Módulos funcionais mapeados:**

- CMS institucional (páginas, notícias, diretoria, serviços, sobre, nossa cidade)
- Campanhas/eventos (inscrição, vouchers, pagamento Asaas)
- Credenciamento (link público + app WebView `/m/:token`)
- Certificados (PDF + envio Resend)
- Associados (cadastro “associe-se”, planos, benefícios, índice CNPJ)
- Vagas e currículos (banco de talentos)
- Área do associado (`frontend/src/app/area-associado/`) — parcial
- Landing dedicada `cenariosetendencias2026`

**Escala do código:**

- `frontend/src/lib/firestore.ts` — **~2.059 linhas** (arquivo “god module”)
- `firestore.rules` — **~697 linhas** (duplicado em `firebase/firestore.rules`)
- 16 rotas Express, **101 páginas** Next.js
- Nenhum `tenantId` em qualquer camada

**Conclusão:** o sistema funciona como **single-tenant hardcoded** (CDL Paulo Afonso). A evolução para SaaS multi-instituição exigirá isolamento por tenant, consolidação de autenticação, redução de lógica crítica no cliente e modularização gradual — **sem quebrar o legado em produção**.

---

## 2. Estrutura de pastas

```
cdl/
├── frontend/          # Next.js 15 (static export em produção)
├── backend/           # Express + Prisma + Firebase Admin
├── firebase/          # firestore.rules, indexes, firebase.json
├── firestore.rules    # cópia/raiz (duplicata da pasta firebase/)
├── scripts/           # importação associados, admin claim
├── docs/              # documentação mínima (ADMIN_SETUP, relatório HTML)
├── netlify.toml       # build e redirects Netlify
├── setup-admin.js     # script utilitário Firebase
├── .cursor/rules/     # 1 regra (project-context.mdc — desatualizada)
└── .gitignore
```

**Não existe ainda:** `apps/`, `packages/`, `AGENTS.md`, `CLAUDE.md`, `pnpm-workspace.yaml`, `docker-compose.yml`, CI em `.github/workflows/`.

---

## 3. Arquivos e pastas sensíveis encontrados

### 3.1 Presentes localmente (corretamente ignorados pelo Git)

| Arquivo | Tipo de risco | Status Git |
|---------|---------------|------------|
| `backend/.env` | Segredos de API, JWT, Firebase service account | Ignorado (`.gitignore`) |
| `backend/.env_api` | Variáveis de deploy aaPanel | Ignorado |
| `frontend/.env.local` | URLs e chaves públicas/privadas do frontend | Ignorado |

**Nenhum valor de segredo foi lido ou registrado neste relatório.**

### 3.2 Versionados no Git (atenção)

| Arquivo | Tipo de risco |
|---------|---------------|
| `scripts/associados-import.json` | **Dados pessoais de associados** (CNPJ, telefone, e-mail, endereço) — ~87 KB, centenas de registros |
| `backend/.env.example` | Placeholders seguros |
| `backend/.env.production.example` | Placeholders seguros |
| `backend/.env_api.example` | Placeholders seguros |
| `frontend/.env.example` | Placeholders seguros |
| `frontend/src/lib/firebase.ts` | Config Firebase **hardcoded** (apiKey, projectId — chaves públicas de cliente, padrão Firebase, mas acoplado ao projeto `sitecdl`) |

### 3.3 Presentes localmente mas não versionados (esperado)

| Pasta/arquivo | Observação |
|---------------|------------|
| `frontend/node_modules/` | Dependências — ignorado |
| `frontend/tsconfig.tsbuildinfo` | Build cache — deveria estar ignorado (está no `.gitignore`) |
| `backend/node_modules/` | Dependências — ignorado |
| `backend/dist/` | Build — ignorado |
| `frontend/.next/` | Build Next — ignorado |

### 3.4 Lacunas no `.gitignore` atual

Não estão explicitamente listados (recomendado na Etapa 1):

- `*.pem`, `*.key`
- `firebase-service-account*.json`, `serviceAccount*.json`
- Padrão amplo `.env.*` com exceção `!.env.example`
- `coverage/`, `logs/`
- `backend/prisma/migrations/` está ignorado — **migrações Prisma não são versionadas** (risco de drift entre ambientes)

### 3.5 Repositórios Git aninhados

Nenhum `.git` aninhado encontrado dentro de `frontend/` ou `backend/`.

---

## 4. Tecnologias em uso

| Camada | Tecnologia | Versão / nota |
|--------|------------|---------------|
| Frontend framework | Next.js | 15.x, `output: 'export'` em produção |
| UI | React 19, Tailwind CSS 3 | |
| Backend | Express 4 | Porta 4000 |
| ORM legado | Prisma 5 | PostgreSQL |
| Banco dinâmico | Firestore | Projeto Firebase `sitecdl` |
| Auth admin | Firebase Auth | Claim + doc `/admins` |
| Auth CMS | JWT + bcrypt | Postgres `User` |
| Pagamentos | Asaas API | Sandbox/produção configurável |
| E-mail certificados | Resend | API + integração Firestore |
| PDF | jsPDF | Frontend e backend |
| Deploy FE | Netlify | `netlify.toml`, Node 18 no build |
| Deploy BE | aaPanel, PM2, Nginx | `backend/scripts/deploy.sh` |
| Validação | — | **Zod não utilizado** em nenhum arquivo |
| Testes automatizados | — | **Não identificados** |
| Monorepo | — | **Não** (pastas soltas `frontend/` + `backend/`) |
| Multi-tenant | — | **Não implementado** |

---

## 5. Riscos críticos

### C1 — Inscrições de evento legíveis publicamente no Firestore

**Onde:** `firestore.rules` — `match /campaigns/{campaignId}/inscricoes/{inscriptionId}`  
**Regra:** `allow get, list: if true;`

**Impacto:** qualquer pessoa com o SDK Firebase (ou REST) pode **listar todas as inscrições** de um evento, incluindo CPF, e-mail, telefone, CNPJ e demais campos do formulário. Violação direta de LGPD e do princípio “não expor dados pessoais em rota pública”.

**Mitigação recomendada (futuro):** restringir leitura a admin autenticado; credenciamento e retomada de inscrição via backend com token; manter índice CPF apenas para `get` unitário validado.

---

### C2 — Dados de associados versionados no repositório

**Onde:** `scripts/associados-import.json` (rastreado pelo Git)

**Impacto:** arquivo contém **dados reais ou derivados de associados** (CNPJ, telefone, endereço, e-mail). Exposição em repositório, histórico Git e clones. Risco LGPD alto.

**Mitigação recomendada (Etapa 1):** remover do versionamento, adicionar ao `.gitignore`, rotacionar se já foi exposto publicamente, usar amostra anonimizada (`associados-import.example.json`).

---

### C3 — Webhook Asaas aceita requisições sem validação se token não configurado

**Onde:** `backend/src/routes/asaas.ts` — `POST /webhook`

**Comportamento:** validação do header `asaas-access-token` **só ocorre se** `cfg.webhookToken` estiver preenchido. Se vazio, o webhook processa qualquer payload.

**Impacto:** confirmação fraudulenta de pagamento, alteração indevida de status de inscrição.

**Mitigação:** rejeitar webhook quando token não configurado; tornar token obrigatório em produção.

---

### C4 — Lógica crítica e dados sensíveis ainda no cliente

**Onde:** `frontend/src/lib/firestore.ts` (~2.059 linhas)

**Impacto:** grande parte das operações (associados, campanhas, inscrições legadas, credenciamento, configurações) executa **direto no browser** contra Firestore. As regras de segurança são a única barreira. Qualquer regra incorreta ou quota excedida derruba funcionalidades (ex.: `resource-exhausted` / `RunAggregationQuery`).

**Mitigação:** migrar progressivamente writes e reads sensíveis para API backend (padrão já iniciado em `/api/public/event-inscription` e rotas Asaas/Resend).

---

### C5 — Ausência total de multi-tenancy

**Onde:** todo o projeto

**Impacto:** nomes, domínios, Firebase project, textos e integrações estão acoplados à CDL Paulo Afonso. Impossível comercializar como SaaS sem refatoração estrutural.

**Mitigação:** introduzir `tenantId` em entidades operacionais, resolução por domínio/subdomínio, configuração por tenant (Etapa 6+).

---

## 6. Riscos altos

### A1 — Autenticação duplicada (Firebase + JWT/Prisma)

Dois sistemas paralelos aumentam superfície de ataque e confusão: admin usa Firebase; CMS legado usa JWT Postgres. README ainda menciona credenciais locais `admin` / `admin123`.

### A2 — Erros internos expostos ao cliente

**Onde:** `backend/src/index.ts` — handler global retorna `err.message` em respostas 500.

**Impacto:** vazamento de detalhes de implementação em produção.

### A3 — Regras Firestore amplas em outras coleções

| Coleção | Leitura pública | Risco |
|---------|-----------------|-------|
| `campaigns` | `get, list: true` | Metadados de eventos — aceitável com ressalvas |
| `contratos` | `get, list: true` | Possível exposição de documentos/contratos |
| `curriculos` | `create: true` (público) | Spam / abuso; dados de candidatos |
| `vagas` | leitura de aprovadas | Menor risco |
| `associados` | apenas admin (leitura) | OK; criação pública restrita em “associe-se” |

### A4 — Arquivo monolítico `firestore.ts`

Manutenção difícil, alto risco de regressão, impossível testar por domínio. Viola princípio de módulos por domínio.

### A5 — Configuração Firebase hardcoded no frontend

`frontend/src/lib/firebase.ts` aponta fixo para `sitecdl`. Multi-tenant exigirá config dinâmica por domínio/tenant.

### A6 — Sem validação estruturada de entrada (Zod)

APIs Express validam manualmente com `typeof` e strings. Risco de payloads malformados e inconsistência.

### A7 — Migrações Prisma não versionadas

`.gitignore` ignora `backend/prisma/migrations/`. Schema existe, mas histórico de migração não acompanha o repo.

### A8 — Cota Firestore (plano Spark)

Projeto `sitecdl` já atingiu `resource-exhausted` por agregações (`getCountFromServer`). Correção parcial em `isInscriptionSoldOutForCampaign` (commit `3a3071e`); funções admin de sync ainda usam agregação.

---

## 7. Riscos médios

### M1 — Duplicata de `firestore.rules` (raiz e `firebase/`)

Risco de publicar regras desatualizadas se editar apenas um arquivo.

### M2 — `.cursor/rules/project-context.mdc` desatualizada

Contém “Este projeto não roda localmente; não instalar Node/npm” — **incorreto** para o estado atual e contradiz o README.

### M3 — `NEXT_PUBLIC_IMGBB_KEY` no cliente

Chave de upload exposta no bundle (padrão de chaves públicas, mas sem restrição de domínio no código).

### M4 — Ausência de rate limiting nas rotas públicas

`/api/public/event-inscription`, webhooks, credenciamento — vulneráveis a abuso por volume.

### M5 — Strings e domínios CDL espalhados

Dezenas de referências a `cdlpauloafonso.com`, `CDL Paulo Afonso`, `apiassas.cdlpauloafonso.com` em código e templates — dificulta white-label.

### M6 — Documentação de produto/IA inexistente

Sem `AGENTS.md`, sem política de segredos, sem roadmap — alto risco de alterações desorganizadas por agentes de IA.

### M7 — Sem CI/CD

Nenhum workflow GitHub Actions. Deploy manual (Netlify + aaPanel).

### M8 — `setup-admin.js` na raiz

Script operacional com potencial de uso incorreto; deve estar documentado e protegido.

---

## 8. Pontos positivos já existentes

- `.env` reais **não estão versionados** (apenas `.env.example` / `.env_api.example`)
- Integrações sensíveis (`integrations/{id}`) **bloqueadas** no Firestore para cliente
- Webhook Asaas **tem** validação por token quando configurado
- Rotas admin críticas (Asaas, Resend, certificados) usam `requireAdminAuth` (Firebase Admin)
- Inscrição pública migrada parcialmente para backend (`/api/public/event-inscription`)
- Deploy backend documentado com scripts (`deploy.sh`, `aapanel-deploy-inline.sh`)
- Separação de montagem de rotas Express corrigida (Asaas antes de auth global)

---

## 9. Decisão recomendada de arquitetura

### Princípio: **Strangler Fig Pattern**

Não reescrever nem mover `frontend/` e `backend/` de imediato. Evoluir em camadas:

```
Fase imediata (Etapas 0–2)
  └── Documentação + higiene + regras IA/Cursor

Fase estrutural (Etapas 3–5)
  └── Monorepo planejado (apps/packages vazios ou espelhados)
  └── Docker local (Postgres, Redis, Mailpit)
  └── Sem mover deploy de produção

Fase multi-tenant (Etapa 6)
  └── Institution / TenantDomain / TenantModule no Postgres
  └── tenantId em coleções Firestore (prefixo ou campo)
  └── Resolução de tenant por Host header / domínio

Fase modular (Etapas 7–11)
  └── Extrair domínios de firestore.ts e rotas Express
  └── Módulo integrations-interactions centralizado
  └── Associados/mensalidades como domínio novo (não misturar com legado)

CDL Paulo Afonso
  └── Primeiro tenant (tenantId fixo inicial, slugs e domínios atuais preservados)
```

### Banco de dados

| Dado | Curto prazo | Médio prazo |
|------|-------------|-------------|
| Metadados SaaS (tenants, planos, módulos) | — | PostgreSQL (Prisma) |
| CMS legado | PostgreSQL | Migrar ou manter por tenant |
| Eventos, inscrições, associados | Firestore + `tenantId` | Avaliar isolamento por projeto Firebase ou namespace |
| Integrações | Firestore `integrations/` | Módulo `packages/integrations` + adapter |

### Autenticação alvo

- **Um** sistema primário: Firebase Auth (ou Auth unificado) com `tenantId` no token
- JWT/Prisma: deprecar gradualmente para CMS ou migrar usuários
- Toda API sensível: `requireAdminAuth` + verificação de `tenantId`

### Frontend alvo

- Manter static export no Netlify por tenant (ou SSR futuro com resolução de domínio)
- Reduzir Firestore direto no cliente ao mínimo (somente leituras públicas não sensíveis)
- Design system e tema por `TenantSetting`

---

## 10. Mapa de módulos atuais → módulos SaaS alvo

| Módulo atual | Localização | Status | Destino SaaS |
|--------------|-------------|--------|--------------|
| CMS institucional | FE + BE Prisma | Legado ativo | `cms` por tenant |
| Eventos/inscrições | FE Firestore + BE API | Ativo, crítico | `events` |
| Pagamentos | BE Asaas | Ativo | `integrations` → Asaas provider |
| Certificados | FE + BE Resend | Ativo | `certificates` |
| Credenciamento | FE + BE | Ativo | `credentialing` |
| Associados | FE Firestore | Parcial | `associates` (novo domínio) |
| Mensalidades/cobrança | — | **Não existe** | `billing` (greenfield) |
| Integrações | BE rotas + Firestore | Parcial | `integrations-interactions` |
| Superadmin | — | **Não existe** | `platform` (greenfield) |

---

## 11. Próximos passos (ordem recomendada)

| # | Etapa | Prioridade | Observação |
|---|-------|------------|------------|
| 1 | **Etapa 1 — Higiene e segurança** | Urgente | Remover `associados-import.json` do Git; reforçar `.gitignore`; `secrets-policy.md` |
| 2 | **Etapa 2 — Documentação IA** | Alta | `AGENTS.md`, `CLAUDE.md`, visão de produto |
| 3 | **Etapa 3 — Cursor Rules** | Alta | Substituir/atualizar `project-context.mdc` |
| 4 | Correção C1 (inscrições públicas) | Urgente operacional | Planejar sem quebrar credenciamento |
| 5 | Correção C3 (webhook obrigatório) | Urgente operacional | Uma linha de política no backend |
| 6 | Etapas 4–6 | Média | Monorepo, Docker, modelo tenant — **concluídas localmente** |
| 7 | Etapas 7–14 | Conforme roadmap | Ver **[roadmap.md](./roadmap.md)** — Etapa 8 Fases A+B feitas; C–F e 9–14 pendentes |

---

## 12. O que NÃO foi feito nesta etapa (conforme escopo)

- Nenhum arquivo de código alterado
- Nenhum refactor
- Nenhuma migração de banco
- Nenhuma alteração de deploy ou produção
- Nenhuma instalação de dependências
- **Nenhum commit ou push** (aguardando autorização explícita do responsável)

---

## 13. Checklist de conclusão — Etapa 0

- [x] Estrutura do projeto analisada
- [x] Apps, frameworks e dependências listados
- [x] Arquivos sensíveis identificados (sem expor valores)
- [x] Frontend, backend, Firebase, Prisma, integrações mapeados
- [x] Riscos críticos, altos e médios documentados
- [x] Tecnologias em uso listadas
- [x] Decisão de arquitetura recomendada registrada
- [x] Próximos passos definidos
- [x] Relatório salvo em `docs/implementation/00-auditoria-inicial.md`

---

## 14. Aguardando validação humana

**Esta etapa está concluída.** Não avançar para a Etapa 1 até validação do responsável.

Ao aprovar, a Etapa 1 deve começar por:

1. Atualizar `.gitignore` (raiz, frontend, backend)
2. Remover `scripts/associados-import.json` do versionamento Git
3. Criar `docs/security/secrets-policy.md`
4. Criar `docs/implementation/01-higiene-seguranca.md`

**Lembrete operacional:** commits e push somente quando explicitamente solicitados e autorizados.
