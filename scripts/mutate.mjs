#!/usr/bin/env node
// Manual mutation check: breaks a rule on purpose, runs the related tests, and requires them to FAIL.
// Usage: node scripts/mutate.mjs   (exit code 1 if any mutant survives)
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const MUTANTS = [
  { id: 'date-leap-year', file: 'src/core/dates/br-date.ts', from: 'y % 4 === 0 && y % 100 !== 0', to: 'y % 4 === 0', test: 'dates' },
  { id: 'date-day-bound', file: 'src/core/dates/br-date.ts', from: 'd > daysIn(y, m)', to: 'd > 31', test: 'dates' },
  { id: 'money-half-up', file: 'src/core/money/money.ts', from: 'r >= 500', to: 'r > 500', test: 'money' },
  { id: 'estorno-sign', file: 'src/core/balance/ledger.ts', from: "type === 'ESTORNO' ? -abs : abs", to: 'abs', test: 'ledger' },
  { id: 'overrun-boundary', file: 'src/core/balance/ledger.ts', from: 'overrun: balance < 0', to: 'overrun: balance <= 0', test: 'ledger' },
  { id: 'over-reversal-compare', file: 'src/core/balance/ledger.ts', from: 'reversed > invoiced && !flagged', to: 'reversed >= invoiced && !flagged', test: 'ledger' },
  { id: 'price-null-end-resolution', file: 'src/core/pricing/price-versions.ts', from: 'addDays(next.validFrom, -1)', to: 'next.validFrom', test: 'pricing' },
  // price-latest-wins is an equivalent mutant: overlaps are trimmed in buildPriceBook, so priceAt never sees two hits.
  { id: 'suspension-end-inclusive', file: 'src/core/dates/br-date.ts', from: '(to === null || date <= to)', to: '(to === null || date < to)', test: 'timeline' },
  { id: 'cutoff-inclusive', file: 'src/core/timeline/state.ts', from: 'date > closureCutoff &&', to: 'date >= closureCutoff &&', test: 'timeline' },
  { id: 'addendum-effect-date', file: 'src/core/timeline/state.ts', from: "e.type === 'ADITIVO_VALOR' && e.effectiveDate <= date)\n    .reduce", to: "e.type === 'ADITIVO_VALOR')\n    .reduce", test: 'timeline' },
  { id: 'extension-end-wins', file: 'src/core/timeline/state.ts', from: 'contract.extensionEndDate ?? contract.originalEndDate', to: 'contract.originalEndDate', test: 'timeline' },
  { id: 'addendum-without-date-review', file: 'src/core/timeline/timeline.ts', from: 'needsReview: true });', to: 'needsReview: false });', test: 'timeline' },
  { id: 'parser-open-suspension-presumed', file: 'src/core/legal-text/parse-legal-text.ts', from: "valid.length === 1 || valid.length > 2", to: 'valid.length > 2', test: 'legal-text' },
  { id: 'parser-closure-date-as-cutoff', file: 'src/core/legal-text/parse-legal-text.ts', from: 'closureReviews.push(', to: '(()=>{})(', test: 'legal-text' },
  { id: 'parser-invalid-date-accepted', file: 'src/core/dates/br-date.ts', from: 'm < 1 || m > 12 ||', to: '', test: 'dates' },
  { id: 'ai-overrides-parser', file: 'src/core/timeline/timeline.ts', from: "for (const [list, origin] of [[parsed, 'TEXTO_PARSEADO'], [approved, 'IA_APROVADA']] as const)", to: "for (const [list, origin] of [[approved, 'IA_APROVADA'], [parsed, 'TEXTO_PARSEADO']] as const)", test: 'timeline' },
];

let survived = 0;
for (const m of MUTANTS) {
  const original = readFileSync(m.file, 'utf8');
  if (!original.includes(m.from)) { console.log(`?? ${m.id}: pattern not found`); survived++; continue; }
  writeFileSync(m.file, original.replace(m.from, m.to));
  const r = spawnSync('npx', ['jest', `test/unit/${m.test}`, '--silent'], { encoding: 'utf8' });
  writeFileSync(m.file, original);
  const killed = r.status !== 0;
  if (!killed) survived++;
  console.log(`${killed ? 'killed  ' : 'SURVIVED'} ${m.id}`);
}
console.log(survived === 0 ? '\nall mutants killed' : `\n${survived} mutant(s) survived`);
process.exit(survived === 0 ? 0 : 1);
