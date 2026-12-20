# PROMPTS.md

Registro dos principais prompts dados à IA (Claude Code) e dos ajustes manuais feitos durante o desenvolvimento. Atualizado no momento em que cada interação acontece.

## Prompt 1 — Briefing inicial e pedido de plano (2026-12-19)

**Entrada (resumo fiel):** entrega da Trilha A (Backend Sênior) do desafio técnico `Desafio_Tecnico_Engenharia_Arquitetura.pdf`, projeto `contract-audit-api`, somente backend. Definiu:

- escopo: ARCHITECTURE.md (máx. 3 páginas A4, medido em PDF), consolidação temporal e saldo, motor de regras por categoria, pipeline de extração incremental com Gemini (mock/real via `.env`) com aprovação humana, suíte Jest de cenários de borda;
- stack: TypeScript, NestJS, PostgreSQL, Prisma, Jest, Docker Compose, Swagger;
- núcleo determinístico em TypeScript puro, dinheiro em centavos, datas `YYYY-MM-DD`, "hoje" injetado;
- origem imutável em schema `src` (role somente leitura) e modelo próprio em `audit` (migrations Prisma);
- lista de armadilhas da origem, seed determinístico com um contrato por caso de borda, ingestão idempotente com advisory lock, lock otimista + UNIQUE, JWT com papéis;
- regras de trabalho: planejar primeiro e esperar aprovação, código em inglês, textos ao cliente em pt-BR, commits pequenos, nenhuma chave no repositório.

**Resultado:** leitura do PDF (3 páginas) e entrega de um plano para aprovação, sem código.

**Ajustes manuais:** nenhum até aqui.

## Prompt 2 — Aprovação do plano com ajustes (2026-12-19)

**Entrada (resumo fiel):** plano aprovado com dez ajustes: (1) sem tabela `extraction_cache`, a chave única de `extraction` é o cache; (2) ingestão em serviço `init` de execução única no compose, não no boot da API; (3) sem SDK `@google/genai`, cliente com `fetch` e modelo padrão `gemini-3.5-flash-lite` configurável; (4) testar o Gemini real com a chave do `.env` antes de escrever o cliente e relatar; (5) FinOps com faixas para volume e taxa de mudança, e preço com fonte e data; (6) limite de aditivos tratado como premissa, sem citar lei; (7) mutação só manual por script; (8) aditivo sem data de efeito vale desde o início e vai para revisão humana, e o CT-018 mostra a IA resolvendo com aprovação; (9) PDF do ARCHITECTURE.md via pandoc para HTML + Chrome headless, páginas contadas com `pdfinfo`, sem instalar nada; (10) `AUDIT_TODAY=2026-12-19` e `git init` liberado.

**Resultado:** git inicializado; fundação do projeto iniciada.

**Ajustes manuais:** nenhum até aqui.

## Prompt 3 — Teste do Gemini real antes do cliente (2026-12-19)

**Entrada (resumo fiel):** chave colocada no `.env`; pediu o teste do Gemini real (endpoint, modelo `gemini-3.5-flash-lite`, structured output, latência e tokens) e relatório antes de escrever o cliente, mantendo `GEMINI_MODE=mock` no `.env`.

**Resultado:** script de sondagem com `fetch` direto, chave enviada pelo header `x-goog-api-key` e nunca impressa. Endpoint `v1beta` respondeu 200; o modelo existe; structured output (`responseMimeType` + `responseSchema`) devolveu JSON válido com citações literais; `usageMetadata` informa os tokens.

**Ajustes manuais:** nenhum.

## Prompt 4 — Núcleo determinístico (2026-12-19)

**Entrada (resumo fiel):** seguir para o núcleo (linha do tempo, preço vigente, parser jurídico, saldo). Exigências para os documentos: registrar no ARCHITECTURE.md que a latência do Gemini foi medida só com texto curto e que o teto de tokens por execução protege contra documentos grandes; no FinOps, preço com fonte e data da consulta, rotulado como estimativa; `verify-gemini.ts` fora dos testes automáticos.

**Resultado:** módulos em `src/core` (datas, dinheiro, normalização do contrato, parser do texto jurídico, linha do tempo e estado na data de execução, versões de preço, razão de saldo e estornos), com testes unitários, um teste de pureza do núcleo e `scripts/mutate.mjs` (mutação manual).

**Ajustes manuais:** a primeira rodada de mutação deixou 4 mutantes vivos; reforcei os testes para 3 deles (ano bissexto de 1900/2000, saldo exatamente zero, estorno igual à fatura). O quarto é equivalente (a sobreposição de preços já é aparada antes da consulta) e ficou documentado no script.

## Prompt 5 — Motor de regras e exigências de documentação (2026-12-19)

**Entrada (resumo fiel):** confirmado seguir para o motor de regras. Ajustes: (1) registrar no DECISIONS.md, como premissa, que o saldo usa o teto da data de emissão da NF e o estado do contrato usa a data de execução, com o exemplo do aditivo; (2) as duas exigências dos documentos devem constar no PROMPTS.md. No motor, o contrato limpo gera zero exceções e a categoria sem pack prova o fallback.

**Exigências para os documentos (a cumprir na fase de documentação):**

- **ARCHITECTURE.md:** registrar que a latência do Gemini (~0,9 s por chamada e ~0,7 s até o primeiro chunk) foi medida **só com texto curto**, e que o teto de tokens por execução (`AI_MAX_TOKENS_PER_RUN`) protege contra documentos grandes.
- **FinOps:** o preço da IA deve trazer **fonte e data da consulta**, rotulado como **estimativa**; volume e taxa de mudança mensal entram como faixas.
- `verify-gemini.ts` fica em `scripts/`, fora dos testes automáticos, e nunca imprime a chave.

**Resultado:** DECISIONS.md iniciado com as premissas de cálculo; motor de regras em `src/core/rules` (ver commits seguintes).

**Ajustes manuais:** nenhum até aqui.

**Resultado do Prompt 5:** motor em `src/core/rules` (interface `Rule`, regras gerais em `general/`, packs TELECOM e OBRAS, `PackRegistry`, `RuleEngine`), normalização dos demais registros de origem e `auditContract`, função pura que roda o fluxo completo de um contrato. Testes de cenário em `test/unit/rules.spec.ts` (contrato limpo nas três categorias com zero exceções e zero revisões; LIMPEZA sem pack; categoria nova só por registro de pack).

**Ajustes manuais do Prompt 5:** a mutação manual (24 mutantes novos) deixou 2 vivos: o estorno nunca gera exceção de saldo e o vínculo por inferência exige a mesma quantidade. Acrescentei um teste para cada um e todos passaram a ser mortos. O erro de tipo do helper de teste (`Omit` em `contract`) foi corrigido à mão.

## Prompt 6 — Saldo por contrato e identificadores em inglês (2026-12-19)

**Entrada (resumo fiel):** antes do Prisma, (1) saldo estourado vira uma exceção por contrato, com a fatura que rompeu o teto como evidência, impacto igual ao excesso atual e chave natural (código, contrato); (2) todos os identificadores em inglês (códigos, ids de regra, enums, estados, tipos de evento e status), textos ao usuário em pt-BR via módulo de mensagens com mapa código → texto e teste de paridade; atualizar testes e mutação e confirmar que tudo passa.

**Resultado:** renomeação em massa por mapa de tokens (códigos, estados, eventos, origens, severidades, tipos de alvo, ids de regra, categorias do seed `TELECOM`/`WORKS`/`CLEANING`), enums como arrays em tempo de execução, regra de saldo reescrita (uma exceção por contrato), `src/i18n/messages.pt-BR.ts` e `test/unit/messages-parity.spec.ts`.

**Ajustes manuais:** a renomeação automática trocou também os valores da coluna de origem `tp_movimento` (`FATURA`/`ESTORNO`); revertidos à mão, pois são valores da origem convertidos na normalização. Na reescrita do saldo, dois mutantes sobreviventes eram equivalentes (estorno não inicia violação; `breaker` preenchido implica saldo ainda negativo): simplifiquei o código em vez de manter a checagem morta.

## Prompt 7 — Prisma, migrations e ingestão (2026-12-19)

**Entrada:** "então siga para o Prisma" (fim do Prompt 6): `db pull` para `src`, schema `audit` com migrations, repositório e ingestão idempotente por contrato com advisory lock.

**Resultado:** `prisma/schema.prisma` (5 modelos de `src` vindos do `db pull` + 14 modelos de `audit`), migrations `0000_src_mirror` e `0001_audit_init`, `IngestionService`, leitor da origem, persistência por upsert, e a suíte de integração com banco de teste próprio (`contract_audit_test`).

**Ajustes manuais / decisões que tomei contra o padrão:**
- O `npm` instalou o Prisma `8.0.0-rc.45` (tag `latest`), com CLI diferente (sem `db pull`/`migrate`). Troquei por `7.10.1`, a última estável.
- O Nest `12` é só ESM e quebrou o Jest em CommonJS; fixei a série `11.2.14`.
- O SQL de migração gerado pelo Prisma tentava criar as tabelas de `src` e o schema; separei em duas migrations, a primeira protegida por verificação de existência, porque `audit_owner` não tem direitos de DDL em `src`.
- O teste de rollback original falhava antes de qualquer escrita, então não provava nada; criei uma costura `afterPersist` que falha depois de todas as escritas, e um mutante (`persistAudit` fora da transação) que ele mata.

## Prompt 8 — Chave da extração por documento, seed e serviço init (2026-12-19)

**Entrada (resumo fiel):** incluir `documentId` na chave única da extração (nunca compartilhar extração entre contratos; cache incremental vale para o mesmo documento), com migration, DECISIONS.md sem a limitação e teste de dois contratos com texto idêntico e aprovações independentes; confirmar que o seed dos 18 contratos cobre cada caso da lista aprovada e que o CT-001 gera zero exceções; depois o serviço `init` do compose e a extração com o Gemini.

**Resultado:** migration `0002_extraction_key_per_document` (nova migration, pois a 0001 já estava aplicada e com checksum registrado); seed determinístico em `seed/` com SQL gerado em `docker/db-init/04-seed-src.sql` e testes de cobertura (todos os casos de borda e armadilhas da origem) e de resultado exato por contrato; `docker compose up` roda `db` → `init` (migrations + ingestão) e foi verificado do zero, com a segunda execução pulando os 18 contratos. Preço do Gemini consultado na página oficial (US$ 0,30 entrada / US$ 2,50 saída por 1M de tokens para o `gemini-3.5-flash-lite`, em 2026-12-19, sem data de atualização na página).

**Ajustes manuais:** o seed revelou três fragilidades do parser, corrigidas com teste: cláusulas condicionais de contrato-padrão ("poderá suspender", "poderá ser rescindido") geravam revisão falsa; títulos em caixa alta ("CLÁUSULA 4ª — DA SUSPENSÃO") idem; "prazo de vigência até 31/12" era lido como efeito de aditivo. A verificação do saldo inicial aceitava só um valor; passou a aceitar o teto ou o teto mais os aditivos. O preço da IA foi trazido por um subagente de leitura de página; usei apenas os dois números e a fonte.

## Prompt 9 — Extração com Gemini (2026-12-19)

**Entrada (resumo fiel):** "siga para a extração com o Gemini": extração incremental (chave = documento + hash do texto + versão do prompt + modelo), saída validada com zod e `responseSchema`, cada campo com citação LITERAL verificada de forma determinística, IA só propõe onde o parser não entendeu, resultado em revisão pendente até aprovação humana, resiliência (timeouts de primeiro chunk e total, retry só para erro recuperável, circuit breaker), falha da IA nunca bloqueia a ingestão, tetos de tokens e custo por execução.

**Resultado:** `core/legal-text/long-form-dates.ts` e `verify-proposal.ts` (puros: datas por extenso, citação literal, data dentro da citação, coerência por tipo, precedência do parser); `infra/ai/` (cliente `fetch` com SSE, cliente mock determinístico com falhas injetáveis, retry com backoff e jitter, circuit breaker com relógio injetável, prompt `v1`, custo estimado); `modules/extraction/` (serviço de extração e serviço de aprovação/rejeição com trava otimista); testes unitários e de integração (cache, tetos, resiliência, citação inventada, duas extrações independentes para textos idênticos, 10 aprovações paralelas → 1 vence e 9 recebem 409); teste que bloqueia padrões de chave nos arquivos publicáveis (provado com um arquivo-isca); `scripts/verify-gemini.ts` fora do Jest.

**Ajustes manuais / decisões contra o padrão:**
- O circuit breaker inicialmente envolvia o retry inteiro, então um documento com 3 tentativas falhas contava como UMA falha e o breaker nunca abria no teste. Inverti: o retry envolve o breaker, que conta cada tentativa; breaker aberto não é repetido.
- O contrato de datas: a citação precisa conter a data proposta (inclusive por extenso). Isso derruba o caso "citação real + data inventada", que só a verificação da citação não pegaria.
- Preço e tokens ficam em `.env` (`AI_PRICE_*`), rotulados como estimativa, com fonte e data da consulta no código.
- A chave nunca aparece em mensagem de erro (redigida) nem em URL (só no header `x-goog-api-key`); há teste para os dois.

## Prompt 10 — API, documentação e verificação final (2026-12-19)

**Entrada (resumo fiel):** continuação do plano aprovado: API com JWT e perfis, serviço `api` no compose, README, DECISIONS.md final, ARCHITECTURE.md (máx. 3 páginas A4, medido em PDF) e verificação ponta a ponta.

**Resultado:** módulos `auth` (JWT HS256 e scrypt sobre `node:crypto`, guarda global com `@Public` e `@Roles`), `api` (consultas, decisão de exceção com trava otimista), filtro de erro `{codigo, mensagem, detalhes}` com mensagens pt-BR e teste de paridade; `main.ts`; serviço `api` no compose (depende de `init` concluído); `scripts/verify-gemini.mjs` rodado contra o Gemini real pelo mesmo cliente de produção (2 eventos aceitos, 1,7 s, 311 tokens de entrada e 151 de saída, custo estimado US$ 0,00047; chave não impressa); README; DECISIONS.md (itens 19 a 33 e limitações); ARCHITECTURE.md renderizado com pandoc → HTML → Chrome headless → `pdfinfo` (2 páginas A4).

**Ajustes manuais / decisões contra o padrão:**
- Sem `@nestjs/jwt`, `passport` e `@nestjs/swagger`: o JWT e o scrypt cabem em `node:crypto` e têm testes; Swagger não é exigido (registrado no DECISIONS.md).
- A mutação mostrou um commit antigo com um mutante gravado em `price-versions.ts` (o script tinha sido interrompido); restaurei e acrescentei o filtro `ONLY=` ao script para repetir só um subconjunto.
- Três mutantes sobreviveram na primeira rodada da IA: o breaker nunca reabrir (a contagem antiga mascarava a falha do teste de meia-abertura), a precedência do parser sem teste de integração, e aprovar uma extração já fechada por validação (versão 0). Corrigi o breaker (zera a contagem ao abrir) e escrevi os testes.
- `verify-gemini` virou `.mjs` sobre o `dist`: Node não resolve imports TypeScript sem extensão e não instalei `tsx`.
- FinOps: só a linha de IA tem número, com fonte e data. Não consultei a tabela de preços do GCP; deixei isso escrito no documento em vez de inventar valores de infraestrutura.

## Prompt 11 — Swagger e FinOps de infraestrutura (2026-12-19)

**Entrada (resumo fiel):** dois ajustes antes de fechar a Trilha A, um commit cada. (1) Swagger: o escopo aprovado incluía `@nestjs/swagger` em todas as rotas; instalar com justificativa, documentar em `/docs` (resumo, tag, Bearer, DTOs com exemplos, respostas 401/403/404/409/422/503), explicar o fluxo de login, teste que gera o OpenAPI e falha se faltar auth, resumo, schema ou erros, atualizar README e remover a decisão de não usar Swagger do DECISIONS.md. (2) FinOps de infraestrutura GCP no ARCHITECTURE.md (Cloud SQL, Cloud Run, Memorystore Redis, Pub/Sub, Cloud Tasks, BigQuery) com preços oficiais, fonte e data, premissas de dimensionamento, o que domina a conta, e no máximo 3 páginas A4.

**Correção de rumo:** na etapa anterior eu tinha decidido não instalar o Swagger ("não é exigido"). Estava errado: o escopo aprovado no plano o incluía (a linha de stack no Prompt 1 o lista). A decisão foi revertida.

### (1) Swagger
**Resultado:** `@nestjs/swagger@11` (a série 11 acompanha o Nest 11), `/docs` e `/docs/json`; `src/http/docs.ts` (decorators `Secured`, `ManagerOnly`, `ApiErrors` com a mensagem pt-BR real como exemplo) e `src/modules/api/dto.ts` (DTOs de entrada e saída com exemplos); teste `openapi.spec.ts` (todas as rotas, resumo e tag, Bearer e 401, schema de sucesso, forma `{codigo, mensagem, detalhes}`, erros esperados por tipo de rota, 403 conferido contra o guard real por sondagem como analista, exemplos nos corpos); 7 mutantes novos, todos mortos.

**Ajustes manuais / decisões:**
- O OpenAPI pedia 422 e 503, que a API não devolvia (validação era 400 e falha da IA não gerava erro HTTP). Não documentei o que não existe: validação passou a responder 422, e `POST /extractions/run` responde 503 (`AI_UNAVAILABLE`) quando a IA falhou em **todos** os candidatos; falha parcial continua 201 com o resumo. Testes e README ajustados.
- Um mutante sobreviveu: trocar `ManagerOnly` por `Roles` removia o 403 do documento, e o teste derivava a regra do próprio documento. O teste passou a sondar o guard de verdade como analista e exigir que o 403 documentado coincida.

### (2) FinOps de infraestrutura
**Resultado:** seção 3 do ARCHITECTURE.md completada com a infraestrutura GCP (Cloud SQL Postgres HA, Cloud Run api e Jobs, Memorystore Redis, Pub/Sub, Cloud Tasks, BigQuery) para o cenário baixo, central e alto, com dimensionamento (vCPU, memória, armazenamento, requisições), preços de lista com fonte e data (2026-12-19), o que domina a conta e o que ficou fora. PDF regenerado: 3 páginas A4 (`pdfinfo`).

**Como obtive os preços:** um agente de leitura de páginas buscou as seis páginas oficiais; usei só os números e as fontes. Nenhuma página mostra data de atualização.

**Ajustes manuais / ressalvas que deixei escritas no documento:**
- As páginas só mostraram os valores de **us-central1**; os de São Paulo não apareceram. Não os inventei: o documento diz que são mais altos e não quantificados.
- As contas (730 h/mês, HA, armazenamento, ociosidade do Cloud Run, cotas gratuitas) foram feitas à mão a partir dos preços lidos; as premissas de dimensionamento (tamanho do banco, tráfego da API, volume de consultas ao BigQuery) são minhas, não medições, e o texto diz isso.
- O Redis aparece como linha **opcional**: não está implementado, e o documento mostra o total com e sem ele.
- Fora da conta, por não terem sido consultados: balanceador, Cloud Armor, Logging, Secret Manager, Artifact Registry e tráfego de saída.

## Prompt 12 — Três correções (2026-12-19)

**Entrada (resumo fiel):** (1) `scripts/mutate.mjs` travava no mutante `retry-no-cap` (laço infinito, sleep falso que nunca cede ao event loop) e deixava o código mutado: sleep falso que cede e guarda no teste, `timeout` por mutante tratado como "morto por timeout", restauração sempre (try/finally e SIGINT/SIGTERM), recusar rodar com working tree sujo nos arquivos a mutar, e provar interrompendo o script. (2) Regra de execução em vigência/suspensão deve usar o líquido (faturas menos estornos) por boletim, sem exceção se o líquido for zero. (3) Evitar ponto flutuante em quantidade e no SLA crítico, e somar o impacto de várias linhas a preços diferentes cada uma pelo seu preço. Um commit pequeno por correção, com teste de regressão.

**Resultado:**
1. Script de mutação reescrito: processo assíncrono (não `spawnSync`) com timer de timeout (120 s unitário, 400 s integração; estouro = "killed (timeout)"), `try/finally` mais handlers de `exit`, SIGINT, SIGTERM e SIGHUP, recusa se `git status` dos arquivos a mutar estiver sujo (código de saída 2). O teste de retry agora cede ao event loop (`setImmediate`) e tem guarda contra mais tentativas que o limite. Prova: com o script rodando mutantes de integração, mandei SIGINT e depois SIGTERM no meio; os dois terminaram com código 130, o arquivo mutado foi restaurado e `git status` ficou limpo, sem processo de jest órfão. `retry-no-cap` agora é morto em cerca de 1 s.
2. `executionValidity` soma faturas menos estornos por boletim; líquido ≤ 0 não gera exceção. Testes: 100% estornada, parcial (impacto líquido), outros códigos da regra, estorno maior que a fatura, estorno de outro boletim. Premissa registrada no DECISIONS.md.
3. `toMilli` e `toHundredths` (inteiros escalados) nas regras de quantidade e nas duas de SLA; impacto do excesso valorado linha a linha. Testes: 0,1 + 0,2 contra 0,3, excesso de um milésimo, estorno, preços diferentes, meio centavo, fronteiras de SLA com deflator decimal.

**Ajustes manuais / ressalvas:**
- Usei `spawn` assíncrono com timer em vez de `spawnSync` com `timeout`: com `spawnSync` o laço fica bloqueado e os handlers de SIGTERM nunca rodam; um `kill` só no processo pai deixaria o arquivo mutado. O efeito pedido (timeout por mutante) é o mesmo.
- "Somar cada linha pelo seu preço" admite mais de uma leitura. Escolhi: a quantidade medida cobre as primeiras linhas faturadas e o excesso são as últimas, cada uma ao seu preço; estorno retira da linha mais recente. É a leitura mais literal e dá o mesmo resultado de antes quando o excesso cabe na última linha. Está no DECISIONS.md como premissa (13d).
- Procurei um caso em que o ponto flutuante errasse a subtração do SLA (por exemplo 98,35 − 0,35) e não achei nenhum com valores de até 3 casas: a subtração em `double` saiu exata. Os testes de fronteira do SLA protegem a regra e a consistência entre as duas regras (89,996), mas o erro de ponto flutuante real que reproduzi foi o da soma de quantidades (0,1 + 0,2).
- O primeiro mutante de arredondamento sobreviveu porque meu teste só tinha um resultado exato; acrescentei o caso de meio centavo.


## Prompt 13 — Correções de revisão (2026-12-19)

**Entrada (resumo fiel):** defeitos encontrados em revisão, um commit pequeno com teste de regressão cada, suíte inteira passando, seed com o mesmo conjunto de exceções (CT-001 sem nenhuma), `ARCHITECTURE.pdf` em no máximo 3 páginas, mutação completa e `git status` limpo ao final: (1) `exceptionId` nulo no saldo do CT-006; (2) prorrogação anterior ao fim original encurtando o prazo; (3) revisão `UNRECOGNIZED_DATE_TEXT` suprimida por documento inteiro; (4) limite de aditivos em ponto flutuante; (5) `/state` relendo a origem (se fosse grande demais, não fazer e registrar); (6) registrar no DECISIONS.md, como evolução de produção, imagens separadas sem root e sem devDependencies, e paginação. A revisão também apontou o container rodando como root com devDependencies.

**Como tratei:** reproduzi cada ponto antes de corrigir. O (4) foi confirmado: `(28000 / 100000) * 100` dá `28.000000000000004`. Um commit por grupo, com teste de regressão e mutante.
1. `balance()` busca `BALANCE_EXCEEDED` ou `EXTENSION_WITHOUT_FUNDS`. Teste com CT-006.
2. Prorrogação anterior ao fim original continua indo para revisão (`INCONSISTENT_DATE`) e deixa de ser aplicada (`extensionEndDate = null`): nunca presumo qual das duas datas é o erro, e o prazo original vale. Teste: o estado entre as duas datas (2025-07-01, 2025-09-10, 2025-12-31) segue `IN_FORCE` com o fim original, 2026-01-01 é `OUT_OF_TERM`, e a revisão segue aberta.
3. Uma revisão só é limpa se o evento aprovado vier **daquela cláusula**: mesma fonte e a citação aprovada contém o trecho marcado (ou o contrário, ou todas as datas escritas no trecho estão na citação). Testes com duas cláusulas no mesmo documento.
4. Limite de aditivos comparado em inteiros (`BigInt`, centésimos de ponto), inclusive o impacto. Teste na fronteira de 28% (exato passa, um centavo acima é exceção) e com limite decimal.
5. `/state` não era grande demais: agora lê `audit.contract` e os eventos vigentes (`superseded_at IS NULL`) e usa o `resolveStateAt` puro, concordando com `/timeline` e `/balance`. Teste: muda a origem sem reingerir e o estado não muda; depois da ingestão, muda.
6. Seção "Evolução de produção" no DECISIONS.md (imagens e paginação). Além disso, implementei o endurecimento do container: alvos `init` (node_modules completo, precisa do CLI do Prisma para migrar) e `api` (`npm ci --omit=dev`), os dois com `USER node` e arquivos com `--chown`. Verifiquei no compose do zero (id = `node`, ingestão e usuários criados) e acrescentei um teste que lê o Dockerfile e o compose.

**Ajustes manuais / ressalvas:**
- O item 6 pedia as imagens como evolução, mas eu já as tinha implementado. O DECISIONS.md diz o que existe e o que falta: o `api` ainda contém `prisma` e `typescript`, porque o próprio `@prisma/client` os traz como dependências (saíram Jest, ts-jest e o resto das devDependencies; a imagem encolheu pouco, de 954 MB para 854 MB). Paginação não foi implementada, só registrada.
- No (3), uma citação aprovada que atravessa duas frases sem conter nenhuma delas por inteiro nem todas as datas dela não limpa a revisão. Prefiro deixar uma revisão a mais na fila do que apagar uma indevidamente.
- A mutação completa acusou um mutante antigo (`rule-addenda-limit-boundary`) como "pattern not found": o código que ele mutava foi reescrito no item 4. Atualizei o padrão para a comparação inteira e ele morreu. É a segunda vez que uma refatoração deixa um padrão de mutante desatualizado (a primeira foi no Prompt 12); o script conta esse caso como sobrevivente justamente para isso não passar despercebido.
- Interrompi uma espera longa pelo resultado da mutação e, antes de continuar, confirmei que o processo ainda estava rodando, sem iniciar uma segunda cópia.

## Prompt 14 — Mensagens de validação em pt-BR (2026-12-19)

**Entrada (resumo fiel):** `detalhes.campos[].problema` saía em inglês, com a mensagem padrão do zod ("Invalid input: expected string, received undefined"). Traduzir para pt-BR, centralizado no módulo de mensagens, por tipo de erro (campo ausente, tipo errado, string vazia ou curta, número fora de faixa, enum inválido, formato inválido, campo desconhecido), sem mudar o formato `{ campo, problema }` nem os códigos; teste que provoque cada tipo e falhe se `problema` tiver palavras em inglês; suíte e mutação completas; PDF com 3 páginas; registrar aqui.

**Resultado:** `validationDetails()` e `VALIDATION_MESSAGES` em `src/i18n/messages.pt-BR.ts`, traduzindo pelo `code` do issue do zod (`invalid_type`, `too_small`, `too_big`, `invalid_value`, `invalid_format`, `unrecognized_keys`). As checagens feitas à mão nos controllers (id, data, filtros) passaram a usar `PARAM_PROBLEMS`, no mesmo módulo. Testes: unitário por tipo de erro (com schemas zod reais) e pela API (login, decisão, aprovação, extração, ids, data, filtros), os dois com detector de palavras em inglês; seis mutantes novos.

**Ajustes manuais / decisões contra o padrão:**
- "Campo ausente" não vem de um único código do zod: um texto ausente é `invalid_type` e um enum ausente é `invalid_value`, ambos sem `input`. Só separei de "valor errado" passando `reportInput: true` ao `safeParse`; o teste de enum ausente pegou isso na primeira rodada.
- "Campo desconhecido" exigia corpos estritos: antes o zod descartava campos extras em silêncio. Agora os corpos usam `.strict()` e a resposta é 422 com um item por campo desconhecido (o `campo` é o nome dele). Corpo que não é objeto usa `campo: "(corpo)"`.
- O código do contrato em `POST /extractions/run` ganhou uma regex (`[A-Za-z0-9._-]+`), para existir um erro real de "formato inválido" na API; o seed e os testes usam códigos nesse padrão.
- O detector de inglês ignora tokens em MAIÚSCULAS (valores de enum como `PENDING_REVIEW` são códigos). Há um teste que prova que o detector reconhece as mensagens padrão do zod, para o teste principal poder falhar de verdade.
- Os testes de integração falharam de início com `AggregateError` no `globalSetup`: o banco do compose não estava no ar. Subi só o `db` e rodei de novo.
