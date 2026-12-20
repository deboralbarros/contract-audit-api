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
