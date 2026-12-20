#!/usr/bin/env node
// Manual mutation check: breaks a rule on purpose, runs the related tests, and requires them to FAIL.
// Usage: node scripts/mutate.mjs   (exit code 1 if any mutant survives)
import { readFileSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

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
  { id: 'rule-qty-net-of-reversals', file: 'src/core/rules/general/quantity-rules.ts', from: 'else cur.reversalsMilli += toMilli(invoice.qty);', to: 'else cur.reversalsMilli += 0;', test: 'rules' },
  { id: 'rule-inference-requires-unique', file: 'src/core/rules/context.ts', from: 'candidates.length === 1', to: 'candidates.length >= 1', test: 'rules' },
  { id: 'rule-inference-same-qty', file: 'src/core/rules/context.ts', from: '&& m.qty === inv.qty', to: '', test: 'rules' },
  { id: 'rule-before-bulletin-date', file: 'src/core/rules/general/quantity-rules.ts', from: 'inv.issueDate < l.measurement.approvalDate', to: 'inv.issueDate > l.measurement.approvalDate', test: 'rules' },
  { id: 'rule-orphan-flagged', file: 'src/core/rules/general/quantity-rules.ts', from: "l.status === 'ORPHAN'", to: "l.status === 'NEVER'", test: 'rules' },
  { id: 'rule-addenda-limit-boundary', file: 'src/core/rules/general/contract-rules.ts', from: 'BigInt(total) * 10000n <= BigInt(c.ceilingCents) * limit100', to: 'BigInt(total) * 10000n < BigInt(c.ceilingCents) * limit100', test: 'rules' },
  { id: 'rule-sla-deflator', file: 'src/core/rules/general/contract-rules.ts', from: 'toHundredths(m.slaPct) - toHundredths(ctx.params.slaDeflatorPp)', to: 'toHundredths(m.slaPct)', test: 'rules' },
  { id: 'rule-sla-boundary', file: 'src/core/rules/general/contract-rules.ts', from: 'effective100 < toHundredths(ctx.params.slaTargetPct)', to: 'effective100 <= toHundredths(ctx.params.slaTargetPct)', test: 'rules' },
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
  // --- AI extraction ---
  { id: 'ai-quote-not-verified', file: 'src/core/legal-text/verify-proposal.ts', from: '!quoteIsLiteral(p.quote, documentText)', to: 'false', test: 'verify-proposal' },
  { id: 'ai-date-not-in-quote', file: 'src/core/legal-text/verify-proposal.ts', from: '!written.includes(p.startDate) ||', to: 'false ||', test: 'verify-proposal' },
  { id: 'ai-end-date-not-in-quote', file: 'src/core/legal-text/verify-proposal.ts', from: '(p.endDate !== null && !written.includes(p.endDate))', to: 'false', test: 'verify-proposal' },
  { id: 'ai-quote-case-insensitive', file: 'src/core/legal-text/verify-proposal.ts', from: "squash(text).includes(q)", to: "squash(text).toLowerCase().includes(q.toLowerCase())", test: 'verify-proposal' },
  { id: 'ai-overrides-parser-event', file: 'src/core/legal-text/verify-proposal.ts', from: "parsedByParser.some((e) => sameEvent(p, e) ||", to: "parsedByParser.some((e) => false &&", test: 'verify-proposal' },
  { id: 'ai-duplicates-accepted', file: 'src/core/legal-text/verify-proposal.ts', from: "accepted.some((a) => a.type === p.type", to: "accepted.some((a) => false && a.type === p.type", test: 'verify-proposal' },
  { id: 'ai-month-accent-sensitive', file: 'src/core/legal-text/long-form-dates.ts', from: ".normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')", to: '', test: 'verify-proposal' },
  { id: 'retry-on-unrecoverable', file: 'src/infra/ai/resilience.ts', from: 'err instanceof AiError && err.recoverable', to: 'err instanceof AiError', test: 'ai-resilience' },
  { id: 'retry-no-cap', file: 'src/infra/ai/resilience.ts', from: 'attempt >= o.maxAttempts', to: 'false', test: 'ai-resilience' },
  { id: 'backoff-not-exponential', file: 'src/infra/ai/resilience.ts', from: 'o.baseDelayMs * 2 ** (attempt - 1)', to: 'o.baseDelayMs', test: 'ai-resilience' },
  { id: 'breaker-threshold', file: 'src/infra/ai/resilience.ts', from: 'this.failures >= this.o.failureThreshold', to: 'this.failures > this.o.failureThreshold', test: 'ai-resilience' },
  { id: 'breaker-never-reopens', file: 'src/infra/ai/resilience.ts', from: "state === 'half-open' || this.failures", to: 'this.failures', test: 'ai-resilience' },
  { id: 'breaker-counts-bad-key', file: 'src/infra/ai/resilience.ts', from: 'err instanceof AiError && err.recoverable) {\n        this.failures++', to: 'err instanceof AiError) {\n        this.failures++', test: 'ai-resilience' },
  { id: 'http-408-not-recoverable', file: 'src/infra/ai/errors.ts', from: 'status === 408 || status === 429', to: 'status === 429', test: 'real-gemini' },
  { id: 'api-key-in-error', file: 'src/infra/ai/real-gemini-client.ts', from: 's.split(this.o.apiKey).join', to: 's.split("\\u0000").join', test: 'real-gemini' },
  { id: 'thinking-tokens-not-counted', file: 'src/infra/ai/real-gemini-client.ts', from: '(chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0)', to: '(chunk.usageMetadata.candidatesTokenCount ?? 0)', test: 'real-gemini' },
  { id: 'cost-output-price', file: 'src/infra/ai/cost.ts', from: 'u.outputTokens * p.outputPerMillion', to: 'u.outputTokens * p.inputPerMillion', test: 'real-gemini' },
  { id: 'extraction-cache-ignored', integration: true, file: 'src/modules/extraction/extraction.service.ts', from: "if (existing && existing.status !== 'EXTRACTION_PENDING') { summary.cached++; continue; }", to: '', test: '' },
  { id: 'extraction-token-cap-ignored', integration: true, file: 'src/modules/extraction/extraction.service.ts', from: 'summary.tokensUsed + estTokens > this.limits.maxTokensPerRun ||', to: 'false ||', test: '' },
  { id: 'extraction-cost-cap-ignored', integration: true, file: 'src/modules/extraction/extraction.service.ts', from: 'summary.estimatedCostUsd + estCost > this.limits.maxCostUsdPerRun', to: 'false', test: '' },
  { id: 'extraction-no-parser-precedence', integration: true, file: 'src/modules/extraction/extraction.service.ts', from: 'verifyProposals(result.events, text, parseLegalText(text).events)', to: 'verifyProposals(result.events, text, [])', test: '' },
  { id: 'approval-no-optimistic-lock', integration: true, file: 'src/modules/extraction/approval.service.ts', from: "where: { id, version: expectedVersion, status: 'PENDING_REVIEW' },\n        data: { status: 'APPROVED'", to: "where: { id },\n        data: { status: 'APPROVED'", test: '' },
  { id: 'approval-ignores-status', integration: true, file: 'src/modules/extraction/approval.service.ts', from: "where: { id, version: expectedVersion, status: 'PENDING_REVIEW' },\n        data: { status: 'APPROVED'", to: "where: { id, version: expectedVersion },\n        data: { status: 'APPROVED'", test: '' },
  { id: 'approval-without-recalculation', integration: true, file: 'src/modules/extraction/approval.service.ts', from: 'await this.ingestion.ingestContract(contractCode);', to: '', test: '' },
  { id: 'approved-event-wrong-source-ref', integration: true, file: 'src/modules/extraction/approval.service.ts', from: 'sourceRef: `ged:${ex.document.sourceId}`', to: 'sourceRef: `ged:0`', test: '' },
  // --- API ---
  { id: 'jwt-expiry-ignored', file: 'src/modules/auth/token.ts', from: 'return c.exp > nowSeconds ? c : null;', to: 'return c;', test: 'auth' },
  { id: 'jwt-signature-unchecked', file: 'src/modules/auth/token.ts', from: '!timingSafeEqual(given, expected)', to: 'false', test: 'auth' },
  { id: 'jwt-role-unvalidated', file: 'src/modules/auth/token.ts', from: "(c.role !== 'MANAGER' && c.role !== 'ANALYST') ||", to: '', test: 'auth' },
  { id: 'password-always-true', file: 'src/modules/auth/password.ts', from: 'return timingSafeEqual(actual, expected);', to: 'return true;', test: 'auth' },
  { id: 'guard-roles-ignored', integration: true, file: 'src/modules/auth/auth.ts', from: 'if (roles && !roles.includes(claims.role))', to: 'if (false)', test: '' },
  { id: 'guard-public-everything', integration: true, file: 'src/modules/auth/auth.ts', from: 'if (!claims) throw new DomainError', to: 'if (false) throw new DomainError', test: '' },
  { id: 'login-unknown-user-accepted', integration: true, file: 'src/modules/auth/auth.ts', from: 'if (!user || !ok)', to: 'if (user && !ok)', test: '' },
  { id: 'decision-no-optimistic-lock', integration: true, file: 'src/modules/api/decision.service.ts', from: "where: { id, version: expectedVersion, status: 'PENDING' },", to: 'where: { id },', test: '' },
  { id: 'decision-not-audited', integration: true, file: 'src/modules/api/decision.service.ts', from: "await tx.auditLog.create({\n        data: { actor, action: `EXCEPTION_", to: "await Promise.resolve({\n        data: { actor, action: `EXCEPTION_", test: '' },
  { id: 'state-uses-today', integration: true, file: 'src/modules/api/query.service.ts', from: 'resolveStateAt(contract, events, executionDate)', to: 'resolveStateAt(contract, events, this.today)', test: '' },
  { id: 'error-leaks-internal', integration: true, file: 'src/http/error.filter.ts', from: "mensagem: ERROR_MESSAGES.INTERNAL_ERROR, detalhes: {} });\n  }", to: "mensagem: String(err), detalhes: {} });\n  }", test: '' },
  // --- OpenAPI completeness ---
  { id: 'docs-route-without-auth', integration: true, file: 'src/modules/api/controllers.ts', from: "@Secured() @ApiErrors('CONTRACT_NOT_FOUND', 'INTERNAL_ERROR')\n  @Get('contracts/:code/balance')", to: "@ApiErrors('CONTRACT_NOT_FOUND', 'INTERNAL_ERROR')\n  @Get('contracts/:code/balance')", test: '' },
  { id: 'docs-route-without-summary', integration: true, file: 'src/modules/api/controllers.ts', from: "@ApiOperation({ summary: 'Fila de revisão manual', description: 'Dados ambíguos ou inválidos que nunca são presumidos.' })", to: '', test: '' },
  { id: 'docs-approve-without-409', integration: true, file: 'src/modules/api/controllers.ts', from: "'EXTRACTION_NOT_FOUND', 'VERSION_CONFLICT', 'INTERNAL_ERROR')\n  @Post('extractions/:id/approve')", to: "'EXTRACTION_NOT_FOUND', 'INTERNAL_ERROR')\n  @Post('extractions/:id/approve')", test: '' },
  { id: 'docs-run-without-503', integration: true, file: 'src/modules/api/controllers.ts', from: "'INVALID_REQUEST', 'AI_UNAVAILABLE', 'INTERNAL_ERROR')", to: "'INVALID_REQUEST', 'INTERNAL_ERROR')", test: '' },
  { id: 'docs-manager-route-without-403', integration: true, file: 'src/modules/api/controllers.ts', from: "@Secured() @ManagerOnly() @ApiErrors('INTERNAL_ERROR')\n  @Post('ingestion/run')", to: "@Secured() @Roles('MANAGER') @ApiErrors('INTERNAL_ERROR')\n  @Post('ingestion/run')", test: '' },
  { id: 'docs-response-without-schema', integration: true, file: 'src/modules/api/controllers.ts', from: "@ApiOkResponse({ type: ContractDetail })", to: "@ApiOkResponse({ description: 'ok' })", test: '' },
  { id: 'ai-outage-not-503', integration: true, file: 'src/modules/api/controllers.ts', from: 'summary.failed === summary.considered', to: 'false', test: '' },
  // --- net of reversals in the validity rule ---
  { id: 'validity-ignores-reversals', file: 'src/core/rules/general/validity-rules.ts', from: "invoice.type === 'INVOICE' ? invoice.totalCents : -invoice.totalCents", to: "invoice.type === 'INVOICE' ? invoice.totalCents : 0", test: 'rules' },
  { id: 'validity-zero-net-flagged', file: 'src/core/rules/general/validity-rules.ts', from: 'b.total <= 0', to: 'b.total < 0', test: 'rules' },
  { id: 'validity-reversal-added', file: 'src/core/rules/general/validity-rules.ts', from: "invoice.type === 'INVOICE' ? invoice.totalCents : -invoice.totalCents", to: 'invoice.totalCents', test: 'rules' },
  // --- scaled integers and per-line pricing ---
  { id: 'qty-compared-as-float', file: 'src/core/rules/general/quantity-rules.ts', from: 'const excessMilli = netMilli - toMilli(m.qty);', to: 'const excessMilli = (b.invoices.reduce((t, i) => t + i.qty, 0) - b.reversalsMilli / 1000 - m.qty) * 1000;', test: 'rules' },
  { id: 'qty-impact-last-price-only', file: 'src/core/rules/general/quantity-rules.ts', from: 'raw += BigInt(stack[i].unitCents) * BigInt(take);', to: 'raw += BigInt(stack[stack.length - 1].unitCents) * BigInt(take);', test: 'rules' },
  { id: 'qty-reversal-from-first-line', file: 'src/core/rules/general/quantity-rules.ts', from: 'for (let i = stack.length - 1; i >= 0 && toTake > 0; i--)', to: 'for (let i = 0; i < stack.length && toTake > 0; i++)', test: 'rules' },
  { id: 'qty-impact-rounds-down', file: 'src/core/rules/general/quantity-rules.ts', from: '(raw + 500n) / 1000n', to: 'raw / 1000n', test: 'rules' },
  { id: 'qty-excess-from-first-lines', file: 'src/core/rules/general/quantity-rules.ts', from: 'for (let i = stack.length - 1; i >= 0 && left > 0; i--)', to: 'for (let i = 0; i < stack.length && left > 0; i++)', test: 'rules' },
  { id: 'sla-hundredths-truncated', file: 'src/core/money/scaled.ts', from: 'Math.round(pct * 100)', to: 'Math.trunc(pct * 100)', test: 'rules' },
  { id: 'sla-critical-boundary-inclusive', file: 'src/core/rules/packs/telecom.ts', from: 'effective100 < SLA_CRITICAL_BELOW_PCT * 100', to: 'effective100 <= SLA_CRITICAL_BELOW_PCT * 100', test: 'rules' },
  { id: 'sla-critical-without-deflator', file: 'src/core/rules/packs/telecom.ts', from: 'toHundredths(m.slaPct) - toHundredths(ctx.params.slaDeflatorPp)', to: 'toHundredths(m.slaPct)', test: 'rules' },
  // --- audit review findings ---
  { id: 'balance-exception-id-only-balance-code', integration: true, file: 'src/modules/api/query.service.ts', from: "code: { in: ['BALANCE_EXCEEDED', 'EXTENSION_WITHOUT_FUNDS'] }", to: "code: 'BALANCE_EXCEEDED'", test: '' },
  { id: 'addenda-limit-as-float', file: 'src/core/rules/general/contract-rules.ts', from: 'if (BigInt(total) * 10000n <= BigInt(c.ceilingCents) * limit100) return [];', to: 'if ((total / c.ceilingCents) * 100 <= ctx.params.addendumLimitPct) return [];', test: 'rules' },
  { id: 'review-cleared-for-whole-document', file: 'src/core/audit/audit-contract.ts', from: 'e.sourceRef === x.source && coversClause(e.quote, x.excerpt)', to: 'e.sourceRef === x.source', test: 'rules' },
  { id: 'inconsistent-extension-applied', file: 'src/core/normalize/contract.ts', from: '    extensionEndDate = null;\n', to: '', test: 'rules' },
  // --- pt-BR validation messages ---
  { id: 'validation-missing-not-detected', file: 'src/i18n/messages.pt-BR.ts', from: "if ((i.code === 'invalid_type' || i.code === 'invalid_value') && i.input === undefined) return MSG.missing;", to: '', test: 'validation-messages' },
  { id: 'validation-empty-as-short', file: 'src/i18n/messages.pt-BR.ts', from: 'return num(i.minimum) <= 1 ? MSG.empty : MSG.tooShort(num(i.minimum));', to: 'return MSG.tooShort(num(i.minimum));', test: 'validation-messages' },
  { id: 'validation-unknown-key-dropped', file: 'src/i18n/messages.pt-BR.ts', from: '(i.keys ?? []).map((k)', to: '[].map((k: string)', test: 'validation-messages' },
  { id: 'validation-range-inclusive-wrong', file: 'src/i18n/messages.pt-BR.ts', from: "(inclusive ? `deve ser maior ou igual a ${n}` : `deve ser maior que ${n}`)", to: "(inclusive ? `deve ser maior que ${n}` : `deve ser maior ou igual a ${n}`)", test: 'validation-messages' },
  { id: 'validation-controller-uses-zod-message', integration: true, file: 'src/modules/api/controllers.ts', from: 'campos: validationDetails(r.error.issues as ValidationIssue[])', to: "campos: r.error.issues.map((i) => ({ campo: i.path.join('.'), problema: i.message }))", test: '' },
  { id: 'validation-body-not-strict', integration: true, file: 'src/modules/api/controllers.ts', from: "decision: z.enum(['CONFIRM', 'DISMISS']), reason: z.string().trim().min(3) }).strict()", to: "decision: z.enum(['CONFIRM', 'DISMISS']), reason: z.string().trim().min(3) })", test: '' },
];

const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null; // e.g. ONLY='^ai-|^approval-' to rerun a subset
const selected = MUTANTS.filter((m) => !only || only.test(m.id));
const TIMEOUT_MS = { unit: 120_000, integration: 400_000 }; // a mutant that hangs (infinite loop) counts as killed

// (d) Refuse to start if a file we are about to mutate has uncommitted changes: restoring "the original" would
// then be ambiguous, and a crash could lose real work.
const files = [...new Set(selected.map((m) => m.file))];
const dirty = spawnSync('git', ['status', '--porcelain', '--', ...files], { encoding: 'utf8' });
if (dirty.status !== 0) { console.error('git status failed: run this inside the repository'); process.exit(2); }
if (dirty.stdout.trim() !== '') {
  console.error(`Refusing to run: uncommitted changes in files that would be mutated:\n${dirty.stdout}Commit or stash them first.`);
  process.exit(2);
}

// (c) The original is ALWAYS put back: after every mutant (finally), on exit, and on SIGINT/SIGTERM/SIGHUP.
let current = null; // { file, original } while a mutant is applied
let child = null;
const restore = () => {
  if (current) { writeFileSync(current.file, current.original); current = null; }
};
process.on('exit', restore);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    if (child) child.kill('SIGKILL');
    restore();
    console.error(`\n${sig}: original restored, aborting`);
    process.exit(130);
  });
}

// Async (not spawnSync) so the signal handlers above can actually run while jest is busy.
const runJest = (args, timeoutMs) =>
  new Promise((resolve) => {
    child = spawn(process.execPath, ['node_modules/jest/bin/jest.js', ...args, '--silent', '--runInBand'], { stdio: 'ignore' });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.on('exit', (code, signal) => { clearTimeout(timer); child = null; resolve({ code, signal, timedOut }); });
  });

let survived = 0;
for (const m of selected) {
  const original = readFileSync(m.file, 'utf8');
  if (!original.includes(m.from)) { console.log(`?? ${m.id}: pattern not found`); survived++; continue; }
  let verdict;
  try {
    current = { file: m.file, original };
    writeFileSync(m.file, original.replace(m.from, m.to));
    const args = m.integration ? ['--selectProjects', 'integration'] : ['--selectProjects', 'unit', `test/unit/${m.test}`];
    const r = await runJest(args, m.integration ? TIMEOUT_MS.integration : TIMEOUT_MS.unit);
    verdict = r.timedOut ? 'killed (timeout)' : r.code !== 0 ? 'killed' : 'SURVIVED';
  } finally {
    restore();
  }
  if (verdict === 'SURVIVED') survived++;
  console.log(`${verdict.padEnd(16)} ${m.id}`);
}
console.log(survived === 0 ? '\nall mutants killed' : `\n${survived} mutant(s) survived`);
process.exit(survived === 0 ? 0 : 1);
