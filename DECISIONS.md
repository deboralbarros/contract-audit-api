# DECISIONS.md

Premissas, decisões e limitações do projeto. Regras que o enunciado não define são **premissas** e estão marcadas como tal.

## Premissas de cálculo

1. **Duas datas, dois usos (premissa).** O **estado do contrato** (vigente, suspenso, encerrado, fora de vigência, teto em vigor) é resolvido na **data de execução do serviço**. O **saldo** de cada lançamento usa o **teto em vigor na data de emissão da NF**.
   Exemplo: um aditivo de valor com efeito em 01/02 não cobre uma fatura emitida em janeiro, mesmo que o serviço faturado tenha sido executado depois de 01/02. A fatura de janeiro estoura o saldo e a de fevereiro, não.
2. **Aditivo sem data de efeito (premissa).** Os aditivos vêm em colunas fixas, sem data. Ficam valendo desde o início do contrato e vão para revisão humana (`ADITIVO_SEM_DATA_EFEITO`). A data só muda por texto jurídico entendido pelo parser ou por evento de IA aprovado por um gestor.
3. **Datas limite inclusivas (premissa).** Início, fim, fim de suspensão e data de corte contam como dias válidos: serviço executado no dia do corte ainda é válido.
4. **Texto ambíguo nunca é presumido.** Suspensão sem fim, datas por extenso, "encerrado em" sem "data de corte" explícita e datas impossíveis (31/02) viram item de revisão manual.
5. **Prorrogação sem verba.** A prorrogação só move o fim da vigência; o teto não muda.
6. **Códigos de domínio em português.** Os códigos de exceção e revisão (`PRECO_ACIMA_DA_LPU`, `ADITIVO_SEM_DATA_EFEITO`…) seguem o vocabulário das tabelas de origem; as mensagens ao usuário ficam em módulo próprio, em pt-BR.
7. **Vínculo fatura–boletim (premissa).** `tb_faturas_sap` não traz o item de serviço, então o item e a data de execução vêm do boletim. Com `id_boletim_ref` NULL, o vínculo só é feito por inferência quando exatamente um boletim ainda não referenciado tem a mesma quantidade; com vários candidatos, vai para revisão (`FATURA_VINCULO_AMBIGUO`); sem candidato, é `FATURA_ORFA`. Estorno sem referência herda o boletim da fatura de mesmo `nr_doc_miro`.
8. **Fatura antes do boletim.** Só é exceção (`FATURA_ANTES_DO_BOLETIM`) quando o vínculo foi inferido e a emissão da NF é anterior à data de aprovação de campo.
9. **Execução sem faturamento não gera exceção financeira.** A regra de vigência avalia apenas boletins que têm fatura vinculada.
10. **Saldo estourado por lançamento.** Cada FATURA que deixa o saldo negativo gera uma exceção própria; um estorno nunca gera exceção de saldo. Se o serviço foi executado na prorrogação, o código é `PRORROGACAO_SEM_VERBA` em vez de `SALDO_ESTOURADO`.
11. **Parâmetros por categoria (premissas).** Meta de SLA 98% para todas. Deflator de SLA: 0 p.p. no geral, 1 p.p. no TELECOM. Limite de aditivos (aditivo 1 + 2 sobre o teto inicial): 50% no geral, 25% no OBRAS. Tolerância de preço: zero. O pack TELECOM acrescenta `SLA_CRITICO` (SLA efetivo abaixo de 90%); o pack OBRAS desliga a regra de SLA e acrescenta `MEDICAO_SEM_APROVACAO_DE_CAMPO`. LIMPEZA fica sem pack de propósito, para provar o fallback.
12. **Saldo inicial.** `vl_saldo_calculado` só é comparado com o teto calculado na data de início; divergência vira revisão (`SALDO_INICIAL_DIVERGENTE`) e o valor nunca é usado como saldo corrente.
