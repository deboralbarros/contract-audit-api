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

## Dependências (uma linha cada)

- `typescript@5`, `jest`, `ts-jest`, `@types/*`: linguagem e testes. TypeScript 7 não é compatível com o `ts-jest`.
- `@nestjs/common|core|platform-express@11`: API. Fixado na série 11 porque a 12 é só ESM e o projeto roda em CommonJS.
- `prisma@7.10.1`, `@prisma/client`, `@prisma/adapter-pg`, `pg`: acesso a dados e migrations. Fixado na última versão estável (a tag `latest` do npm aponta para um release candidate com outro fluxo de trabalho); o adapter `pg` é o driver exigido pelo Prisma 7.
- `dotenv`: o CLI do Prisma e os testes leem o `.env`.
- `zod`: validação da configuração e (nas próximas etapas) da saída da IA.
- `reflect-metadata`, `rxjs`: exigidos pelo NestJS.
