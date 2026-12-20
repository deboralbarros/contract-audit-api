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
