#!/usr/bin/env node
// Manual mutation check: breaks a rule on purpose, runs the related tests, and requires them to FAIL.
// Usage: node scripts/mutate.mjs   (exit code 1 if any mutant survives)
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const MUTANTS = [
  { id: 'date-leap-year', file: 'src/core/dates/br-date.ts', from: 'y % 4 === 0 && y % 100 !== 0', to: 'y % 4 === 0', test: 'dates' },
  { id: 'date-day-bound', file: 'src/core/dates/br-date.ts', from: 'd > daysIn(y, m)', to: 'd > 31', test: 'dates' },
  { id: 'money-half-up', file: 'src/core/money/money.ts', from: 'r >= 500', to: 'r > 500', test: 'money' },
  { id: 'estorno-sign', file: 'src/core/balance/ledger.ts', from: "type === 'REVERSAL' ? -abs : abs", to: 'abs', test: 'ledger' },
  { id: 'overrun-boundary', file: 'src/core/balance/ledger.ts', from: 'overrun: balance < 0', to: 'overrun: balance <= 0', test: 'ledger' },
  { id: 'over-reversal-compare', file: 'src/core/balance/ledger.ts', from: 'reversed > invoiced && !flagged', to: 'reversed >= invoiced && !flagged', test: 'ledger' },
  { id: 'price-null-end-resolution', file: 'src/core/pricing/price-versions.ts', from: 'addDays(next.validFrom, -1)', to: 'next.validFrom', test: 'pricing' },
  // price-latest-wins is an equivalent mutant: overlaps are trimmed in buildPriceBook, so priceAt never sees two hits.
  { id: 'suspension-end-inclusive', file: 'src/core/dates/br-date.ts', from: '(to === null || date <= to)', to: '(to === null || date < to)', test: 'timeline' },
  { id: 'cutoff-inclusive', file: 'src/core/timeline/state.ts', from: 'date > closureCutoff &&', to: 'date >= closureCutoff &&', test: 'timeline' },
  { id: 'addendum-effect-date', file: 'src/core/timeline/state.ts', from: "e.type === 'VALUE_ADDENDUM' && e.effectiveDate <= date)\n    .reduce", to: "e.type === 'VALUE_ADDENDUM')\n    .reduce", test: 'timeline' },
  { id: 'extension-end-wins', file: 'src/core/timeline/state.ts', from: 'contract.extensionEndDate ?? contract.originalEndDate', to: 'contract.originalEndDate', test: 'timeline' },
  { id: 'addendum-without-date-review', file: 'src/core/timeline/timeline.ts', from: 'needsReview: true });', to: 'needsReview: false });', test: 'timeline' },
  { id: 'parser-open-suspension-presumed', file: 'src/core/legal-text/parse-legal-text.ts', from: "valid.length === 1 || valid.length > 2", to: 'valid.length > 2', test: 'legal-text' },
  { id: 'parser-closure-date-as-cutoff', file: 'src/core/legal-text/parse-legal-text.ts', from: 'closureReviews.push(', to: '(()=>{})(', test: 'legal-text' },
  { id: 'parser-invalid-date-accepted', file: 'src/core/dates/br-date.ts', from: 'm < 1 || m > 12 ||', to: '', test: 'dates' },
  { id: 'ai-overrides-parser', file: 'src/core/timeline/timeline.ts', from: "for (const [list, origin] of [[parsed, 'PARSED_TEXT'], [approved, 'AI_APPROVED']] as const)", to: "for (const [list, origin] of [[approved, 'AI_APPROVED'], [parsed, 'PARSED_TEXT']] as const)", test: 'timeline' },
  // --- rule engine ---
  { id: 'rule-price-strict-compare', file: 'src/core/rules/general/pricing-rules.ts', from: 'diff > ctx.params.priceToleranceCents', to: 'diff >= ctx.params.priceToleranceCents', test: 'rules' },
  { id: 'rule-price-uses-issue-date', file: 'src/core/rules/general/pricing-rules.ts', from: 'priceAt(ctx.priceBook, measurement.itemCode, measurement.executionDate)', to: 'priceAt(ctx.priceBook, measurement.itemCode, invoice.issueDate as string)', test: 'rules' },
  { id: 'rule-validity-suspension-mapped', file: 'src/core/rules/general/validity-rules.ts', from: "SUSPENDED: 'EXECUTION_DURING_SUSPENSION',", to: '', test: 'rules' },
  { id: 'rule-validity-closure-mapped', file: 'src/core/rules/general/validity-rules.ts', from: "TERMINATED: 'EXECUTION_AFTER_CUTOFF',", to: '', test: 'rules' },
  { id: 'rule-validity-uses-issue-date', file: 'src/core/rules/general/validity-rules.ts', from: 'ctx.stateAt(m.executionDate)', to: "ctx.stateAt('2025-12-31')", test: 'rules' },
  { id: 'rule-balance-ceiling-at-issue-date', file: 'src/core/rules/context.ts', from: 'ceilingAt(args.contract, args.events, d)', to: "ceilingAt(args.contract, args.events, '2999-12-31')", test: 'rules' },
  { id: 'rule-extension-detection', file: 'src/core/rules/general/balance-rules.ts', from: 'ctx.stateAt(exec).inExtension : false', to: 'false : false', test: 'rules' },
  { id: 'rule-qty-net-of-reversals', file: 'src/core/rules/general/quantity-rules.ts', from: "invoice.type === 'INVOICE' ? invoice.qty : -invoice.qty", to: 'invoice.qty', test: 'rules' },
  { id: 'rule-inference-requires-unique', file: 'src/core/rules/context.ts', from: 'candidates.length === 1', to: 'candidates.length >= 1', test: 'rules' },
  { id: 'rule-inference-same-qty', file: 'src/core/rules/context.ts', from: '&& m.qty === inv.qty', to: '', test: 'rules' },
  { id: 'rule-before-bulletin-date', file: 'src/core/rules/general/quantity-rules.ts', from: 'inv.issueDate < l.measurement.approvalDate', to: 'inv.issueDate > l.measurement.approvalDate', test: 'rules' },
  { id: 'rule-orphan-flagged', file: 'src/core/rules/general/quantity-rules.ts', from: "l.status === 'ORPHAN'", to: "l.status === 'NEVER'", test: 'rules' },
  { id: 'rule-addenda-limit-boundary', file: 'src/core/rules/general/contract-rules.ts', from: 'pct <= ctx.params.addendumLimitPct', to: 'pct < ctx.params.addendumLimitPct', test: 'rules' },
  { id: 'rule-sla-deflator', file: 'src/core/rules/general/contract-rules.ts', from: 'm.slaPct - ctx.params.slaDeflatorPp', to: 'm.slaPct', test: 'rules' },
  { id: 'rule-sla-boundary', file: 'src/core/rules/general/contract-rules.ts', from: 'effective < ctx.params.slaTargetPct', to: 'effective <= ctx.params.slaTargetPct', test: 'rules' },
  { id: 'pack-disabled-ignored', file: 'src/core/rules/engine.ts', from: '!disabled.has(r.id)', to: 'true', test: 'rules' },
  { id: 'pack-extra-rules-ignored', file: 'src/core/rules/engine.ts', from: '...(pack?.extraRules ?? [])', to: '', test: 'rules' },
  { id: 'pack-params-ignored', file: 'src/core/rules/engine.ts', from: '...(pack?.params ?? {})', to: '', test: 'rules' },
  { id: 'rule-total-mismatch', file: 'src/core/rules/general/pricing-rules.ts', from: 'expected !== inv.totalCents', to: 'false', test: 'rules' },
  { id: 'audit-today-future-date', file: 'src/core/normalize/rows.ts', from: 'if (v > today)', to: 'if (false)', test: 'rules' },
  { id: 'audit-opening-balance-review', file: 'src/core/audit/audit-contract.ts', from: 'if (opening.diverges)', to: 'if (false)', test: 'rules' },
  { id: 'audit-cross-source-cutoff-conflict', file: 'src/core/audit/audit-contract.ts', from: 'cutoffs.length > 1', to: 'cutoffs.length > 5', test: 'rules' },
  { id: 'balance-clears-when-restored', file: 'src/core/rules/general/balance-rules.ts', from: 'if (!e.overrun) breaker = null;', to: '', test: 'rules' },
  { id: 'balance-first-breaker-kept', file: 'src/core/rules/general/balance-rules.ts', from: 'else if (!prevOverrun) breaker = e;', to: 'else breaker = e;', test: 'rules' },
  { id: 'balance-impact-is-current-excess', file: 'src/core/rules/general/balance-rules.ts', from: 'impactCents: -last.balanceCents', to: 'impactCents: inv.totalCents', test: 'rules' },
  { id: 'balance-one-per-contract-subject', file: 'src/core/rules/general/balance-rules.ts', from: "subjectType: 'CONTRACT', subjectId: ctx.contract.code,", to: "subjectType: 'INVOICE_ENTRY', subjectId: String(inv.id),", test: 'rules' },
  { id: 'label-parity-missing-label', file: 'src/i18n/messages.pt-BR.ts', from: "  SLA_CRITICAL: 'SLA efetivo em nível crítico',\n", to: '', test: 'messages-parity' },
  { id: 'label-parity-orphan-label', file: 'src/i18n/messages.pt-BR.ts', from: "LOW: 'Baixa' };", to: "LOW: 'Baixa', EXTRA: 'x' } as any;", test: 'messages-parity' },
  // --- ingestion (integration, needs the compose db) ---
  { id: 'ingest-advisory-lock-removed', integration: true, file: 'src/modules/ingestion/ingestion.service.ts', from: "await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'contract:' + code}, 0))`;", to: '', test: '' },
  { id: 'ingest-unchanged-not-skipped', integration: true, file: 'src/modules/ingestion/ingestion.service.ts', from: 'existing?.sourceHash === hash', to: 'false', test: '' },
  { id: 'ingest-overwrites-human-status', integration: true, file: 'src/modules/ingestion/persist.ts', from: 'impactCents: toBig(f.impactCents), evidence: json(f.evidence), active: true, lastDetectedAt: now,', to: "impactCents: toBig(f.impactCents), evidence: json(f.evidence), active: true, lastDetectedAt: now, status: 'PENDING' as const, version: 0,", test: '' },
  { id: 'ingest-events-not-superseded', integration: true, file: 'src/modules/ingestion/persist.ts', from: 'data: { supersededAt: now } });', to: 'data: {} });', test: '' },
  { id: 'ingest-reversal-sign', integration: true, file: 'src/modules/ingestion/persist.ts', from: "i.type === 'REVERSAL' ? -i.totalCents : i.totalCents", to: 'i.totalCents', test: '' },
  { id: 'ingest-stale-exception-not-deactivated', integration: true, file: 'src/modules/ingestion/persist.ts', from: 'naturalKey: { notIn: found } }, data: { active: false } }', to: 'naturalKey: { notIn: found } }, data: {} }', test: '' },
  { id: 'ingest-not-transactional', integration: true, file: 'src/modules/ingestion/ingestion.service.ts', from: 'await persistAudit(tx,', to: 'await persistAudit(this.prisma as never,', test: '' },
  // --- seed ---
  { id: 'seed-parser-boilerplate-flagged', file: 'src/core/legal-text/parse-legal-text.ts', from: 'if (CONDITIONAL_RE.test(f) && d.raw.length === 0 && !LONG_FORM_DATE_RE.test(f)) continue;', to: '', test: 'seed' },
  { id: 'seed-parser-heading-flagged', file: 'src/core/legal-text/parse-legal-text.ts', from: 'if (d.raw.length === 0 && clause === clause.toUpperCase()) continue;', to: '', test: 'seed' },
  { id: 'seed-clean-contract-gets-an-exception', file: 'seed/data.ts', from: "inv(103, '4500010102', 103, 'FATURA', '05/04/2025', 60, 1500)", to: "inv(103, '4500010102', 103, 'FATURA', '05/04/2025', 60, 1510)", test: 'seed' },
  { id: 'seed-drift-from-committed-sql', file: 'seed/data.ts', from: "meas(101, 'FIB-INSTAL', '14/02/2025', '17/02/2025', 40, 99.5)", to: "meas(101, 'FIB-INSTAL', '14/02/2025', '17/02/2025', 41, 99.5)", test: 'seed' },
  { id: 'seed-coverage-edge-case-dropped', file: 'seed/data.ts', from: "edgeCases: ['orphan-invoice']", to: "edgeCases: ['price-above-lpu']", test: 'seed' },
];

let survived = 0;
for (const m of MUTANTS) {
  const original = readFileSync(m.file, 'utf8');
  if (!original.includes(m.from)) { console.log(`?? ${m.id}: pattern not found`); survived++; continue; }
  writeFileSync(m.file, original.replace(m.from, m.to));
  const args = m.integration ? ['jest', '--selectProjects', 'integration', '--silent'] : ['jest', '--selectProjects', 'unit', `test/unit/${m.test}`, '--silent'];
  const r = spawnSync('npx', args, { encoding: 'utf8' });
  writeFileSync(m.file, original);
  const killed = r.status !== 0;
  if (!killed) survived++;
  console.log(`${killed ? 'killed  ' : 'SURVIVED'} ${m.id}`);
}
console.log(survived === 0 ? '\nall mutants killed' : `\n${survived} mutant(s) survived`);
process.exit(survived === 0 ? 0 : 1);
