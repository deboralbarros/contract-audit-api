# DECISIONS.md

Premissas, decisões e limitações do projeto. Regras que o enunciado não define são **premissas** e estão marcadas como tal.

## Premissas de cálculo

1. **Duas datas, dois usos (premissa).** O **estado do contrato** (vigente, suspenso, encerrado, fora de vigência, teto em vigor) é resolvido na **data de execução do serviço**. O **saldo** de cada lançamento usa o **teto em vigor na data de emissão da NF**.
   Exemplo: um aditivo de valor com efeito em 01/02 não cobre uma fatura emitida em janeiro, mesmo que o serviço faturado tenha sido executado depois de 01/02. A fatura de janeiro estoura o saldo e a de fevereiro, não.
2. **Aditivo sem data de efeito (premissa).** Os aditivos vêm em colunas fixas, sem data. Ficam valendo desde o início do contrato e vão para revisão humana (`ADDENDUM_WITHOUT_EFFECT_DATE`). A data só muda por texto jurídico entendido pelo parser ou por evento de IA aprovado por um gestor.
3. **Datas limite inclusivas (premissa).** Início, fim, fim de suspensão e data de corte contam como dias válidos: serviço executado no dia do corte ainda é válido.
4. **Texto ambíguo nunca é presumido.** Suspensão sem fim, datas por extenso, "encerrado em" sem "data de corte" explícita e datas impossíveis (31/02) viram item de revisão manual.
5. **Prorrogação sem verba.** A prorrogação só move o fim da vigência; o teto não muda.
6. **Identificadores em inglês, textos em pt-BR.** Códigos de exceção e de revisão (`PRICE_ABOVE_LPU`, `ORPHAN_INVOICE`, `BALANCE_EXCEEDED`…), ids de regra (`general.price-above-lpu`), estados (`IN_FORCE`, `SUSPENDED`, `TERMINATED`, `OUT_OF_TERM`, `TERM_UNDEFINED`), tipos de evento e origens são identificadores em inglês. Só o que o cliente lê fica em pt-BR, em `src/i18n/messages.pt-BR.ts`, com um mapa código → texto protegido por teste de paridade (falta de rótulo ou rótulo órfão falha a suíte). Os nomes das colunas e tabelas de origem (`tb_faturas_sap`, `tp_movimento`…) e seus valores (`FATURA`, `ESTORNO`) permanecem como na origem e são convertidos na normalização (`INVOICE`, `REVERSAL`). Os códigos de categoria do seed também são em inglês (`TELECOM`, `WORKS`, `CLEANING`).
7. **Vínculo fatura–boletim (premissa).** `tb_faturas_sap` não traz o item de serviço, então o item e a data de execução vêm do boletim. Com `id_boletim_ref` NULL, o vínculo só é feito por inferência quando exatamente um boletim ainda não referenciado tem a mesma quantidade; com vários candidatos, vai para revisão (`AMBIGUOUS_INVOICE_LINK`); sem candidato, é `ORPHAN_INVOICE`. Estorno sem referência herda o boletim da fatura de mesmo `nr_doc_miro`.
8. **Fatura antes do boletim.** Só é exceção (`INVOICE_BEFORE_BULLETIN`) quando o vínculo foi inferido e a emissão da NF é anterior à data de aprovação de campo.
9. **Execução sem faturamento não gera exceção financeira.** A regra de vigência avalia apenas boletins que têm fatura vinculada.
10. **Saldo estourado: uma exceção por contrato.** Chave natural `(código, contrato)`. A exceção reflete o estado **atual**: existe enquanto o saldo líquido estiver negativo e some se um estorno o restaurar. A evidência é o lançamento de fatura que rompeu o teto na violação corrente (nova violação após uma recuperação aponta o novo lançamento), e o impacto é o excesso atual sobre o teto. Estorno nunca é o lançamento que rompe. Se esse lançamento cobre serviço executado na prorrogação, o código é `EXTENSION_WITHOUT_FUNDS` em vez de `BALANCE_EXCEEDED`.
11. **Parâmetros por categoria (premissas).** Meta de SLA 98% para todas. Deflator de SLA: 0 p.p. no geral, 1 p.p. no TELECOM. Limite de aditivos (aditivo 1 + 2 sobre o teto inicial): 50% no geral, 25% no WORKS. Tolerância de preço: zero. O pack TELECOM acrescenta `SLA_CRITICAL` (SLA efetivo abaixo de 90%); o pack WORKS desliga a regra de SLA e acrescenta `MEASUREMENT_WITHOUT_FIELD_APPROVAL`. CLEANING fica sem pack de propósito, para provar o fallback.
12. **Saldo inicial (premissa).** `vl_saldo_calculado` é só o saldo inicial, nunca o saldo corrente. Como a origem não diz se ele já inclui os aditivos (que não têm data), aceito dois valores: o teto inicial, ou o teto inicial mais os aditivos 1 e 2. Qualquer outro valor vira revisão (`OPENING_BALANCE_MISMATCH`).

## Persistência e migrations

13. **Origem imutável por privilégio, não por convenção.** O schema `src` é criado e carregado por SQL de inicialização como superusuário. O role `app_user` só tem `SELECT` em `src` e nenhum `DELETE` em `audit`: a aplicação só insere e atualiza. Testes de integração provam que `DELETE`, `UPDATE`, `INSERT`, `TRUNCATE`, `DROP` e `ALTER` em `src` são negados (código `42501`).
14. **Dois roles.** `audit_owner` roda as migrations; `app_user` roda a API. Por isso as migrations são aplicadas com `prisma migrate deploy` (sem shadow database), e uma nova migration é escrita com `prisma migrate diff`.
15. **`0000_src_mirror` é um espelho protegido.** O Prisma precisa conhecer as tabelas de `src` (tipos vindos de `prisma db pull`), mas não pode criá-las. A migration 0000 só cria o que faltar (em um banco vazio, como o de teste) e não faz nada no banco real, onde o baseline é marcado com `migrate resolve --applied 0000_src_mirror`. O serviço `init` do compose faz isso automaticamente.
16. **Histórico sem apagar.** Eventos da linha do tempo que deixam de ser produzidos recebem `superseded_at`; exceções que deixam de ser detectadas ficam `active = false`. Decisão humana, status e `version` nunca são sobrescritos pela ingestão.
17. **Ingestão.** Uma transação por contrato com `pg_advisory_xact_lock`, upsert por chave natural ou de origem, e hash do conteúdo lido (linhas de origem, eventos aprovados, versão do motor e "hoje") para pular o que não mudou. Falha em um contrato desfaz só esse contrato. Linhas da origem que apontam para contratos inexistentes (a origem não tem FK) são contadas no relatório da execução.
18. **Cache da extração por documento.** A chave única da extração é `(documento, hash do texto, versão do prompt, modelo)`, e ela é o cache incremental: o mesmo documento só é reprocessado se o texto, o prompt ou o modelo mudarem. Uma extração nunca é compartilhada entre documentos, logo nunca entre contratos, mesmo que dois anexos tenham texto idêntico: cada um tem a sua extração, a sua aprovação e os seus eventos.

## IA (Gemini) e aprovação humana

19. **A IA propõe, nunca calcula.** Nenhum cálculo (linha do tempo, preço, saldo, regras) lê saída de IA. A IA só é chamada para documentos em que o parser determinístico não entendeu uma data (`UNRECOGNIZED_DATE_TEXT`, por exemplo datas por extenso). O resultado fica em `PENDING_REVIEW` até um gestor aprovar pela API; só então vira evento com origem `AI_APPROVED` e o contrato é recalculado. Rejeição guarda o motivo. Tudo vai para `audit_log`.
20. **Cada campo vem com citação literal, verificada por código.** A citação precisa estar no texto do documento (só espaços em branco são normalizados; maiúsculas, palavras a mais ou paráfrase reprovam), e as datas propostas precisam estar escritas na própria citação (inclusive por extenso). Sem citação válida, o campo é descartado e o motivo é guardado em `discarded_fields`. Se nada sobra, a extração fecha como `REJECTED` por `system:validation` e não pode ser aprovada.
21. **O parser vence a IA.** Se o parser já entendeu um evento do mesmo tipo (e, no caso do aditivo, do mesmo número), a proposta da IA é descartada (`ALREADY_UNDERSTOOD_BY_PARSER`). Na linha do tempo, a precedência é origem estruturada > texto entendido pelo parser > IA aprovada.
22. **Saída validada duas vezes.** `responseSchema` do Gemini (saída estruturada) e `zod` do nosso lado. JSON inválido ou fora do formato é erro não recuperável: não é repetido, o documento fica "extração pendente" e a ingestão determinística segue normalmente.
23. **Resiliência.** Timeout de primeiro chunk (8 s) e total (30 s) via streaming SSE; retry com backoff exponencial e jitter **só** para erro recuperável (timeout, 408, 429, 5xx, rede); circuit breaker que conta cada tentativa (abre após 5 falhas seguidas, meia-abertura com uma tentativa de teste após 60 s). Erros 4xx de requisição (chave inválida, modelo inexistente) não são repetidos e não contam contra a saúde do serviço. Falha da IA nunca bloqueia a ingestão.
24. **FinOps por execução.** Antes de chamar, estimo os tokens (caracteres/4 + prompt fixo + reserva de saída). Se a execução passar de `AI_MAX_TOKENS_PER_RUN` ou `AI_MAX_COST_USD_PER_RUN`, o documento **não é chamado** e fica `EXTRACTION_PENDING` (motivo `RUN_BUDGET_EXCEEDED`) para a próxima execução. Tokens reais e custo estimado são gravados por extração. O preço é **estimativa**, configurável (`AI_PRICE_*`), lido em 2026-12-19 em https://ai.google.dev/gemini-api/docs/pricing (modelo `gemini-3.5-flash-lite`, camada paga padrão: US$ 0,30 por 1 M de tokens de entrada e US$ 2,50 por 1 M de saída; a saída inclui tokens de raciocínio).
25. **Latência medida só com texto curto.** Os números de latência (cerca de 0,9 s por chamada e 0,7 s até o primeiro chunk na primeira sondagem; 1,7 s para uma extração completa com dois eventos no `verify-gemini`) vieram de textos curtos. Não há medição com documentos grandes; o teto de tokens por execução é a proteção contra eles.
26. **Sem SDK do Google.** Cliente próprio com `fetch`: a superfície usada é um endpoint, e assim os timeouts, a redação da chave nas mensagens de erro e o teste com `fetch` falso ficam sob controle. A chave só viaja no cabeçalho `x-goog-api-key`, nunca em URL, log ou mensagem de erro. `GEMINI_MODE=mock` é o padrão: o mock lê as mesmas redações por extenso e aceita falhas injetáveis para os testes.

## API, segurança e escopo

27. **Autenticação simples.** JWT HS256 sobre `node:crypto` (um único algoritmo fixo, sem negociação de `alg`) e senhas com `scrypt`: nenhuma dependência extra para algo de cerca de 60 linhas e coberto por testes (assinatura adulterada, expirado, `alg: none`, papel desconhecido). Dois perfis: `MANAGER` (aprova/rejeita extração, roda extração e ingestão) e `ANALYST` (lê e decide exceções). O login responde igual para usuário inexistente e senha errada.
28. **Decisões concorrentes.** Decisão de exceção e aprovação de extração usam trava otimista: o chamador envia a `version` que viu e o `UPDATE ... WHERE id AND version AND status = 'PENDING'` só vence uma vez; as demais recebem 409 `VERSION_CONFLICT`. `UNIQUE` no banco (`exception_decision.exception_id`, `approved_event(extraction_id, idx)`) é a segunda barreira. Testes disparam 10 chamadas paralelas e exigem 1 vitória e 9 conflitos, no serviço e por HTTP.
29. **Erros da API.** Sempre `{ codigo, mensagem, detalhes }`: código em inglês estável, mensagem em pt-BR do módulo de mensagens (com teste de paridade e teste contra código morto). Erro inesperado vira 500 genérico; o detalhe só vai para o log.
30. **Sem multi-tenant por regional (fora do escopo).** A regional é só um atributo do contrato. Isolamento por regional exigiria claims no token e filtro em toda consulta (ou row level security); está registrado como evolução, não implementado.
31. **Documentação da API em `/docs` (OpenAPI).** Cada rota tem resumo, tag, autenticação Bearer, DTOs com exemplos e as respostas de erro possíveis. Um teste gera o documento e falha se uma rota ficar sem autenticação, resumo, schema de resposta ou erros esperados (401, 403, 404, 409, 422, 503), e confere o 403 documentado contra o guard real. Validação de corpo, filtro ou parâmetro inválido responde **422** (`INVALID_REQUEST`). `POST /extractions/run` responde **503** (`AI_UNAVAILABLE`) quando a IA falhou para todos os documentos candidatos; falha parcial continua sendo 201 com o resumo, e nada se perde (o documento fica "extração pendente").
32. **Limite de aditivos é premissa de negócio.** 50% no geral e 25% em obras (item 11) são valores assumidos para demonstrar regras por categoria. Não se apoiam em norma; devem ser confirmados com o jurídico do cliente.
33. **Segredos.** Nenhuma chave no repositório: `.env` fica no `.gitignore`, `.env.example` só tem placeholders e um teste varre os arquivos publicáveis (rastreados e novos não ignorados) atrás de padrões de chave. Provei o teste colocando uma chave falsa num arquivo e vendo a suíte falhar. A verificação contra o Gemini real (`scripts/verify-gemini.mjs`) está fora dos testes automáticos e nunca imprime a chave.

## Limitações conhecidas

- A extração só roda em documentos que o parser sinalizou; um documento com data por extenso sem as palavras-chave do parser (aditivo, suspensão, corte) nem chega à IA.
- Estimativa de tokens por caracteres/4 é conservadora, mas é aproximação; o custo real é o gravado depois da chamada.
- Um aditivo sem data aprovado por IA muda o teto desde a data aprovada; faturas anteriores continuam sendo avaliadas com o teto da época da emissão (item 1).
- A ingestão é por contrato; a lista de contratos vem inteira em memória (milhares cabem, ver ARCHITECTURE.md para a estratégia em escala maior).
- Sem paginação nos endpoints de listagem (o volume do desafio é pequeno); entra junto com a evolução de escala.
- O recálculo depois da aprovação roda na mesma requisição. Se falhar, a aprovação permanece (`recalculated: false`) e a próxima ingestão aplica.

## Dependências extras desta etapa

A extração, o JWT e o scrypt usam apenas `fetch`, `node:crypto` e o que já estava instalado (`zod` valida a saída da IA). A única adição é `@nestjs/swagger` (abaixo).

## Dependências (uma linha cada)

- `typescript@5`, `jest`, `ts-jest`, `@types/*`: linguagem e testes. TypeScript 7 não é compatível com o `ts-jest`.
- `@nestjs/common|core|platform-express@11`: API. Fixado na série 11 porque a 12 é só ESM e o projeto roda em CommonJS.
- `prisma@7.10.1`, `@prisma/client`, `@prisma/adapter-pg`, `pg`: acesso a dados e migrations. Fixado na última versão estável (a tag `latest` do npm aponta para um release candidate com outro fluxo de trabalho); o adapter `pg` é o driver exigido pelo Prisma 7.
- `dotenv`: o CLI do Prisma e os testes leem o `.env`.
- `zod`: validação da configuração, do corpo das requisições e da saída da IA.
- `reflect-metadata`, `rxjs`: exigidos pelo NestJS.
- `@nestjs/swagger@11`: gera o OpenAPI e a página `/docs` a partir dos decorators das rotas; a série 11 acompanha o Nest 11 (a 12 exige Nest 12).
