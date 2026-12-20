# ARCHITECTURE.md — contract-audit-api (Trilha A)

**Princípio:** o cálculo (vigência, preço, saldo, regras) é determinístico e não lê IA; a IA só *propõe* e nada vale sem aprovação humana. Todas as premissas estão em [DECISIONS.md](DECISIONS.md).

## 1. Topologia GCP (desenho de produção)

```
  Gestor / Analista
        │ HTTPS
        ▼
  Cloud Load Balancing + Cloud Armor
        │
        ▼                         ┌──────────────────────────────┐
  Cloud Run "api" (NestJS) ─────▶ │ Secret Manager: JWT, chave   │
        │            │            │ do Gemini, senhas de banco   │
        │            │            └──────────────────────────────┘
        │            └──HTTPS, streaming──▶ Gemini API
        │ VPC, IP privado
        ▼
  Cloud SQL PostgreSQL (HA, backup + PITR) ◀── Cloud Run Jobs "ingest" e "extract"
   ├ schema src   (origem; app_user só SELECT)      ▲ Cloud Scheduler (e, em escala,
   └ schema audit (modelo próprio; Prisma)          └ Cloud Tasks: 1 tarefa por contrato)

  Cloud Logging / Monitoring / Error Reporting  ◀── todos os serviços
  Artifact Registry + Cloud Build (CI/CD)
```

- **Cloud Run (api)** serve a API; **Cloud Run Jobs** rodam ingestão e extração (lotes, sem expor porta). É o desenho do `docker-compose`: `db` → `init` (migrations + 1ª ingestão, executa uma vez) → `api`.
- **Cloud SQL** com IP privado e dois roles: `audit_owner` (migrations, só no job de deploy) e `app_user` (runtime: `SELECT` em `src`; `SELECT/INSERT/UPDATE` em `audit`; **sem `DELETE`**). A origem é imutável por privilégio.
- **Segredos** só no Secret Manager; o repositório tem `.env.example` com placeholders e um teste que barra padrões de chave.
- **Observabilidade:** log estruturado por execução de ingestão/extração (`ingestion_run`, tokens e custo por extração) e `audit_log` para toda decisão humana.

## 2. Modelo de domínio vs. tabelas de origem (DER)

```
  contract ─┬─< contract_event      linha do tempo, com origem e citação
            ├─< price_version       LPU com vigência resolvida
            ├─< measurement         boletim de medição
            ├─< invoice_entry       fatura e estorno
            ├─< ledger_entry        razão: consumo, teto, saldo
            ├─< audit_exception ─── 1:1 ─ exception_decision  (version = trava)
            ├─< manual_review_item  dado ambíguo, nunca presumido
            └─< document ─< extraction ─< approved_event ─▶ vira contract_event
  apoio: ingestion_run, audit_log, api_user
```

| Origem (`src`, imutável) | Como chega ao modelo próprio (`audit`) | Armadilha tratada |
|---|---|---|
| `tb_contratos_mestre` | `contract` + eventos de início, fim, prorrogação e aditivo | datas `DD/MM/AAAA` em texto; aditivos em colunas fixas e sem data; `vl_saldo_calculado` é só o saldo inicial |
| `tb_itens_lpu_origem` | `price_version` | fim de vigência NULL após reajuste; reajuste retroativo |
| `tb_medicoes_campo` | `measurement` | SLA bruto; execução e aprovação em datas distintas |
| `tb_faturas_sap` | `invoice_entry`, `ledger_entry` | ESTORNO gravado positivo; vários lançamentos por `nr_doc_miro`; `id_boletim_ref` NULL; sem FK |
| `tb_anexos_ged` | `document` → `extraction` → `approved_event` | suspensão e corte só em texto livre |

Mudanças em relação à origem: datas viram `DATE` ISO (parser estrito, `31/02` recusado); dinheiro vira centavos inteiros (`BIGINT`); suspensão e corte, que só existem em texto livre, viram eventos com **citação literal** e `origin` (`STRUCTURED_SOURCE`, `PARSED_TEXT`, `AI_APPROVED`); a ausência de FK vira vínculo fatura→boletim explícito (informado, inferido por quantidade única, ou `ORPHAN_INVOICE`). Nada é apagado: eventos substituídos recebem `superseded_at`, exceções que somem ficam `active=false`, e decisão humana nunca é sobrescrita pela ingestão.

## 3. Estimativa FinOps (estimativa, com premissas explícitas)

**Preço da IA (estimativa):** `gemini-3.5-flash-lite`, camada paga padrão, **US$ 0,30 por 1 M de tokens de entrada e US$ 2,50 por 1 M de saída** (a saída inclui tokens de raciocínio). Fonte: https://ai.google.dev/gemini-api/docs/pricing, consultada em **2026-12-19** (a página não mostra data de atualização). Preços mudam; ficam em `AI_PRICE_INPUT_PER_M_USD` / `AI_PRICE_OUTPUT_PER_M_USD`.

**Premissas (faixas, não pontos):** 3.000–10.000 contratos (central 5.000); 2–6 anexos por contrato; **5–20 % dos anexos** têm data que o parser não lê e vão à IA; documento de 1.500–8.000 tokens de entrada e 150–600 de saída; **2–8 % dos anexos mudam por mês** (central 4 %).

| Cenário | Documentos à IA | Custo (US$) |
|---|---|---|
| Carga inicial, central (5.000 × 4 anexos × 10 %) | ≈ 2.000 | ≈ 3,6 (cada ≈ 0,0018) |
| Carga inicial, faixa | 300 a 12.000 | ≈ 0,3 a ≈ 48 |
| Mês seguinte, **com cache incremental** (central) | ≈ 80 | ≈ 0,14 |
| Mês seguinte, faixa | 6 a 960 | ≈ 0,006 a ≈ 3,9 |
| Mês seguinte **sem cache** (reprocessa tudo, central) | ≈ 2.000 | ≈ 3,6 |

O cache por `(documento, hash do texto, versão do prompt, modelo)` reduz a conta mensal em ~25× no cenário central. Trocar a versão do prompt ou o modelo reprocessa tudo de propósito: custo pontual igual ao da carga inicial. **Teto por execução** (`AI_MAX_TOKENS_PER_RUN`, `AI_MAX_COST_USD_PER_RUN`): o excesso não é chamado e fica "extração pendente" para a próxima execução; tokens e custo reais ficam gravados por extração. **Infraestrutura (Cloud SQL, Cloud Run, rede) não foi precificada**: não consultei a tabela do GCP; é custo fixo, dominado pelo banco, e deve ser feita na calculadora oficial antes de qualquer compromisso. Com os números acima, a linha de IA é pequena e controlada; o que cresce com o volume é banco e computação.

**Latência do Gemini:** os ≈ 0,9 s por chamada (≈ 0,7 s até o primeiro chunk) e os 1,7 s de uma extração completa com dois eventos foram medidos **apenas com texto curto**. Não há medição com documentos grandes: o que protege contra eles é o **teto de tokens por execução** (estimativa antes da chamada) mais os timeouts de primeiro chunk (8 s) e total (30 s).

## 4. Escala: milhares de contratos, centenas de categorias

- **Regras desacopladas.** Um *motor* executa um conjunto geral de regras e, por categoria, um **pack** (módulo puro: parâmetros + regras que acrescenta ou desliga) escolhido por um registro. Categoria sem pack cai no conjunto geral (provado com `CLEANING`). Nova categoria = novo arquivo e registro; o núcleo não muda. Hoje há dois packs (`TELECOM`, `WORKS`).
- **Centenas de categorias.** Mover parâmetros (meta e deflator de SLA, limite de aditivos, tolerância) do código para uma tabela `category_params` com vigência, versionada e editável sem deploy; o pack fica só com o que é *lógica* diferente. Teste de contrato por pack (cenário limpo = zero exceções; um caso por regra).
- **Milhares de contratos.** A ingestão já é por contrato (transação + `pg_advisory_xact_lock`) e pula o que não mudou (hash das linhas lidas + versão do motor + "hoje"). Em escala: Cloud Tasks distribui um contrato por tarefa para N instâncias do job; o lock garante que duas tarefas do mesmo contrato não se pisem; falha de um contrato não para os demais. Mudar o motor (`ENGINE_VERSION`) reprocessa tudo de forma controlada.
- **Banco.** Índices por `(contrato, data)` já existem; particionar `ledger_entry` e `audit_exception` por hash do contrato quando passar de dezenas de milhões de linhas; réplica de leitura para consultas; paginação por cursor nas listagens.
- **IA em escala.** Fila de extração com orçamento por execução (já implementado), prioridade para contratos com maior impacto, e fila assíncrona em lote para o passivo da carga inicial. O circuit breaker evita martelar um serviço fora do ar.

## 5. O que está implementado e o que é desenho de produção

| Implementado e testado | Só desenho (não implementado) |
|---|---|
| Núcleo puro: datas, centavos, parser jurídico, linha do tempo, preço vigente, razão e saldo, motor + 2 packs + fallback | Cloud Run, Cloud SQL HA, Cloud Tasks, Scheduler, Secret Manager, Cloud Armor |
| Origem imutável por privilégio (DELETE negado); ingestão idempotente, transacional, com lock e sem sobrescrever decisão humana | Fan-out por contrato em várias instâncias; particionamento; réplica de leitura |
| Extração Gemini real + mock: citação literal, cache incremental, tetos, retry, breaker, aprovação com trava otimista | Parâmetros por categoria em tabela com vigência; paginação; fila em lote |
| API com JWT e perfis, decisões, concorrência (N chamadas paralelas: 1 vence, N-1 recebem 409) | Multi-tenant por regional (fora do escopo, DECISIONS.md item 30); Swagger |
| Docker Compose: banco, `init` (migrations + ingestão) e `api` | Métricas e alertas (Monitoring); CI/CD (Cloud Build) |
| Suíte Jest (unitária e de integração) e mutação manual | Teste de carga |
