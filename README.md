# contract-audit-api

API de auditoria de contratos (Trilha A, Backend Sênior): consolida a linha do tempo de cada contrato, controla o saldo, aplica regras por categoria e usa o Gemini para **propor** eventos que o parser não entendeu, sempre com aprovação humana. NestJS + TypeScript + PostgreSQL + Prisma + Jest.

Documentos: [ARCHITECTURE.md](ARCHITECTURE.md) (topologia GCP, DER, FinOps, escala), [DECISIONS.md](DECISIONS.md) (premissas e limitações), [PROMPTS.md](PROMPTS.md) (uso de IA no desenvolvimento).

## Subir tudo

```bash
cp .env.example .env     # ajuste as senhas; mantenha GEMINI_MODE=mock
docker compose up --build
```

O Compose sobe três serviços, nesta ordem:

1. **db**: PostgreSQL 16. Na primeira subida cria os roles e carrega o schema `src` (as 5 tabelas de origem, com o seed de 18 contratos).
2. **init** (executa uma vez e termina): aplica as migrations do schema `audit` como `audit_owner`, roda a primeira ingestão como `app_user` (somente leitura em `src`) e cria os usuários de demonstração. Rodar de novo não duplica nada: a ingestão pula o que não mudou.
3. **api**: só inicia depois que o `init` terminou com sucesso. Porta `API_PORT` (padrão 3002). Banco exposto em `DB_PORT` (padrão 5441).

Quando `docker compose up` termina de subir, a ingestão já foi feita. Confira:

```bash
curl localhost:3002/health
TOKEN=$(curl -s -X POST localhost:3002/auth/login -H 'content-type: application/json' \
  -d '{"username":"manager","password":"<DEMO_MANAGER_PASSWORD do .env>"}' | jq -r .token)
curl -s localhost:3002/contracts -H "authorization: Bearer $TOKEN" | jq
```

Usuários: `manager` (perfil MANAGER) e `analyst` (perfil ANALYST); senhas em `DEMO_MANAGER_PASSWORD` e `DEMO_ANALYST_PASSWORD`.

## Roteiro de demonstração (CT-018, o caso da IA)

```bash
# 1. o contrato chega com 3 itens de revisão manual: datas por extenso que o parser não lê
curl -s "localhost:3002/manual-review?contract=CT-018" -H "authorization: Bearer $TOKEN" | jq
# 2. a IA (mock por padrão) propõe eventos, cada um com citação literal do documento
curl -s -X POST localhost:3002/extractions/run -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{}'
curl -s "localhost:3002/extractions?status=PENDING_REVIEW" -H "authorization: Bearer $TOKEN" | jq
# 3. nada mudou nos cálculos até um gestor aprovar
curl -s -X POST localhost:3002/extractions/1/approve -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"version":0}'
# 4. depois da aprovação o contrato é recalculado: aparecem BALANCE_EXCEEDED e EXECUTION_DURING_SUSPENSION
curl -s "localhost:3002/exceptions?contract=CT-018" -H "authorization: Bearer $TOKEN" | jq '.[].code'
```

## Endpoints

Documentação interativa (OpenAPI): **http://localhost:3002/docs** (JSON em `/docs/json`). Para testar pelo navegador: `POST /auth/login`, copie o `token`, clique em **Authorize** e cole.

Todos exigem `Authorization: Bearer <token>`, exceto `/health` e `/auth/login`. Erros: `{ "codigo", "mensagem", "detalhes" }` com 401, 403, 404, 409 (versão), 422 (requisição inválida) e 503 (IA indisponível).

| Método e rota | Perfil | O que faz |
|---|---|---|
| `POST /auth/login` | público | `{username, password}` → token (8 h) |
| `GET /health` | público | liveness + banco |
| `GET /contracts?category=` | qualquer | contratos, com exceções e revisões abertas |
| `GET /contracts/:code` | qualquer | resumo do contrato |
| `GET /contracts/:code/timeline` | qualquer | eventos consolidados (origem, citação) |
| `GET /contracts/:code/state?executionDate=AAAA-MM-DD` | qualquer | estado e teto na **data de execução** |
| `GET /contracts/:code/balance` | qualquer | razão por lançamento e saldo atual |
| `GET /exceptions?contract=&status=&code=` | qualquer | exceções detectadas |
| `POST /exceptions/:id/decision` | qualquer | `{decision: CONFIRM\|DISMISS, reason, version}`; versão velha → 409 |
| `GET /manual-review?contract=` | qualquer | dados ambíguos que ninguém presume |
| `POST /ingestion/run` | MANAGER | reingere (idempotente) |
| `POST /extractions/run` | MANAGER | roda a extração por IA (`{contract?}`); 503 se a IA falhou em todos |
| `GET /extractions[/:id]` | qualquer | propostas, descartes, tokens e custo estimado |
| `POST /extractions/:id/approve` | MANAGER | `{version}`; vira evento `AI_APPROVED` e recalcula |
| `POST /extractions/:id/reject` | MANAGER | `{version, reason}` |

## Gemini real

`GEMINI_MODE=mock` (padrão) não faz nenhuma chamada de rede. Para o modelo real, ponha `GEMINI_MODE=real` e `GEMINI_API_KEY` no `.env` (nunca no repositório). Para só conferir a conexão, sem rodar a API:

```bash
npm run build && node --env-file=.env scripts/verify-gemini.mjs
```

O script fica fora da suíte automática e nunca imprime a chave.

## Testes

```bash
npm ci
docker compose up -d db          # os testes de integração usam o banco do compose (banco separado: contract_audit_test)
npm run test:unit                # núcleo puro, parser, regras, IA (fetch falso), seed, segredos
npm run test:integration         # ingestão, extração, aprovação, API, concorrência, privilégios do banco
npm run test:mutation            # mutação manual: quebra regras de propósito e exige teste vermelho
npx tsc --noEmit
```

O núcleo (`src/core`) é TypeScript puro, sem Nest, Prisma, relógio ou IA; "hoje" é injetado (`AUDIT_TODAY`). Dinheiro em centavos inteiros; datas `AAAA-MM-DD` sem fuso.

## Migrations e origem imutável

- `src` (origem) é criado por SQL de inicialização e `app_user` só tem `SELECT` nele. `DELETE` em `src` é negado (testado).
- `audit` é do Prisma: `prisma/migrations`, aplicadas com `npm run db:migrate` (`prisma migrate deploy` como `audit_owner`). Nova migration: `prisma migrate diff` (sem shadow database). Detalhes em DECISIONS.md, itens 13 a 17.
- `npm run seed:generate` regenera `docker/db-init/04-seed-src.sql` a partir de `seed/`; um teste falha se o SQL versionado divergir.

## Estrutura

```
src/core        núcleo puro: datas, dinheiro, parser jurídico, linha do tempo, preço, saldo, regras, auditoria
src/infra       config (zod), Prisma, cliente Gemini (fetch), retry e circuit breaker
src/modules     ingestion, extraction (extração + aprovação), api (consultas, decisões), auth
src/i18n        todos os textos em pt-BR (com teste de paridade)
seed/           18 contratos determinísticos, um por caso de borda
```
