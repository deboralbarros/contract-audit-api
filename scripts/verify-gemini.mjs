/**
 * Manual check of the REAL Gemini endpoint. Not part of the automated tests (they never touch the network).
 * Run:  npm run build && node --env-file=.env scripts/verify-gemini.mjs
 * Needs GEMINI_API_KEY in .env. The key is only sent in the x-goog-api-key header and is never printed.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { RealGeminiClient } = require('../dist/src/infra/ai/real-gemini-client.js');
const { verifyProposals } = require('../dist/src/core/legal-text/verify-proposal.js');
const { parseLegalText } = require('../dist/src/core/legal-text/parse-legal-text.js');
const { costUsd, DEFAULT_PRICING } = require('../dist/src/infra/ai/cost.js');

const key = process.env.GEMINI_API_KEY;
if (!key || key.startsWith('your-')) {
  console.error('GEMINI_API_KEY is not set in .env');
  process.exit(1);
}
const model = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
const client = new RealGeminiClient({ apiKey: key, model, firstChunkTimeoutMs: 8000, totalTimeoutMs: 30000 });
const text = 'TERMO ADITIVO Nº 1\nO presente Termo produzirá efeitos financeiros a partir de 1º de março de 2025.\nFica suspensa a execução dos serviços entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025.';

try {
  const t0 = Date.now();
  const r = await client.extract(text);
  const ms = Date.now() - t0;
  const { accepted, discarded } = verifyProposals(r.events, text, parseLegalText(text).events);
  console.log(JSON.stringify({ model, latencyMs: ms, usage: r.usage, estimatedCostUsd: costUsd(r.usage, DEFAULT_PRICING), proposed: r.events.length, accepted: accepted.length, discarded: discarded.map((d) => d.reason), events: accepted }, null, 2));
} catch (err) {
  console.error(`FAILED: ${err.name} ${err.code ?? ''} ${err.message}`); // messages are redacted of the key by the client
  process.exit(1);
}
