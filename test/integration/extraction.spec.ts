import { DomainError } from '../../src/common/errors';
import { RuleEngine } from '../../src/core/rules/engine';
import { defaultRegistry } from '../../src/core/rules/registry';
import { DEFAULT_PRICING } from '../../src/infra/ai/cost';
import { MockFault, MockGeminiClient } from '../../src/infra/ai/mock-gemini-client';
import { CircuitBreaker } from '../../src/infra/ai/resilience';
import { ApprovalService } from '../../src/modules/extraction/approval.service';
import { ExtractionLimits, ExtractionService } from '../../src/modules/extraction/extraction.service';
import { IngestionService } from '../../src/modules/ingestion/ingestion.service';
import { SEED } from '../../seed/data';
import { doc } from '../fixtures/builders';
import { bundleFor } from '../support/bundles';
import { openTestDb, TestDb } from '../support/db';

const TODAY = '2026-12-19';
let db: TestDb;
const engine = () => new RuleEngine(defaultRegistry());
const ingestion = () => new IngestionService(db.prisma, engine(), TODAY, () => new Date('2026-12-19T12:00:00Z'));
const LIMITS: ExtractionLimits = { maxTokensPerRun: 200_000, maxCostUsdPerRun: 1, maxOutputTokens: 2048 };
const extraction = (client = new MockGeminiClient(), limits = LIMITS, breaker = new CircuitBreaker({ failureThreshold: 5, cooldownMs: 60_000 })) =>
  new ExtractionService(db.prisma, client, breaker, { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, sleep: async () => undefined }, DEFAULT_PRICING, limits);
const approval = () => new ApprovalService(db.prisma, ingestion());
const q = async (sql: string, params: unknown[] = []) => (await db.admin.query(sql, params)).rows;
const count = async (table: string, where = 'true') => Number((await q(`SELECT count(*) FROM audit.${table} WHERE ${where}`))[0].count);
const exCodes = async (contract: string) => (await q('SELECT code FROM audit.audit_exception WHERE contract_code = $1 AND active ORDER BY code', [contract])).map((r) => r.code);
const reviewCodes = async (contract: string) => (await q('SELECT code FROM audit.manual_review_item WHERE contract_code = $1 AND active ORDER BY code', [contract])).map((r) => r.code);

const ct018 = () => SEED.find((s) => s.bundle.contract.cd_contrato === 'CT-018')!.bundle;
const ADDENDUM_TEXT = 'TERMO ADITIVO Nº 1\nO presente Termo Aditivo produzirá efeitos financeiros a partir de 1º de março de 2025.';

beforeAll(() => { db = openTestDb(); });
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.reset(); });

async function seedCt018(): Promise<void> {
  await db.insertBundle(ct018());
  await ingestion().runAll('test');
}

describe('AI extraction: proposals wait for a human and change no calculation', () => {
  it('proposes events with literal quotes, tokens and estimated cost, and leaves every calculation untouched', async () => {
    await seedCt018();
    const before = { ex: await exCodes('CT-018'), ev: await count('contract_event'), ledger: await q('SELECT balance_cents FROM audit.ledger_entry ORDER BY seq') };
    const s = await extraction().run({ actor: 'test' });
    expect(s).toMatchObject({ considered: 2, proposed: 2, cached: 0, failed: 0, deferredByBudget: 0 });
    expect(s.tokensUsed).toBeGreaterThan(0);

    const rows = await q('SELECT * FROM audit.extraction ORDER BY id');
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r).toMatchObject({ status: 'PENDING_REVIEW', version: 0, prompt_version: 'v1', model: 'mock-gemini' });
      expect(r.input_tokens).toBeGreaterThan(0);
      expect(Number(r.estimated_cost_usd)).toBeGreaterThan(0);
      expect(r.content_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(r.proposed_events).toHaveLength(1);
    }
    const quotes = rows.flatMap((r) => r.proposed_events.map((e: { quote: string }) => e.quote));
    const texts = (await q('SELECT conteudo_extraido_txt AS t FROM src.tb_anexos_ged WHERE id_anexo IN (1802, 1803)')).map((r) => r.t as string).join('\n');
    quotes.forEach((quote) => expect(texts.includes(quote)).toBe(true));

    // nothing changed: no approved event, same exceptions, same timeline, same balances
    expect(await count('approved_event')).toBe(0);
    expect(await exCodes('CT-018')).toEqual(before.ex);
    expect(await count('contract_event')).toBe(before.ev);
    expect(await q('SELECT balance_cents FROM audit.ledger_entry ORDER BY seq')).toEqual(before.ledger);
    expect(await reviewCodes('CT-018')).toEqual(['ADDENDUM_WITHOUT_EFFECT_DATE', 'UNRECOGNIZED_DATE_TEXT', 'UNRECOGNIZED_DATE_TEXT']);
  });

  it('only documents the parser could not read are sent to the AI', async () => {
    await db.insertBundle(bundleFor('CT-OK', 0, { documents: [doc(1, 'CONTRATO', 'CLÁUSULA 1ª. O contrato poderá ser rescindido mediante aviso prévio.')] }));
    await ingestion().runAll('test');
    const client = new MockGeminiClient();
    expect(await extraction(client).run({ actor: 'test' })).toMatchObject({ considered: 0 });
    expect(client.calls).toBe(0);
  });

  it('approval turns proposals into approved events and the recalculation changes the audit', async () => {
    await seedCt018();
    await extraction().run({ actor: 'test' });
    const [a, b] = await q('SELECT id, version FROM audit.extraction ORDER BY id');
    const r1 = await approval().approve(BigInt(a.id), a.version, 'gestor');
    const r2 = await approval().approve(BigInt(b.id), b.version, 'gestor');
    expect([r1.recalculated, r2.recalculated]).toEqual([true, true]);

    expect(await exCodes('CT-018')).toEqual(['BALANCE_EXCEEDED', 'EXECUTION_DURING_SUSPENSION']);
    expect(await reviewCodes('CT-018')).toEqual([]);
    const events = await q("SELECT type, origin, effective_date::text AS d FROM audit.contract_event WHERE origin = 'AI_APPROVED' AND superseded_at IS NULL ORDER BY type");
    expect(events).toEqual([{ type: 'SUSPENSION', origin: 'AI_APPROVED', d: '2025-02-12' }, { type: 'VALUE_ADDENDUM', origin: 'AI_APPROVED', d: '2025-03-01' }]);
    expect(await count('approved_event')).toBe(2);
    expect((await q("SELECT action FROM audit.audit_log WHERE entity_type = 'EXTRACTION' ORDER BY id")).map((x) => x.action)).toEqual([
      'EXTRACTION_PROPOSED', 'EXTRACTION_PROPOSED', 'EXTRACTION_APPROVED', 'EXTRACTION_APPROVED',
    ]);
    expect(await q('SELECT status, version, decided_by FROM audit.extraction ORDER BY id')).toEqual([
      { status: 'APPROVED', version: 1, decided_by: 'gestor' }, { status: 'APPROVED', version: 1, decided_by: 'gestor' },
    ]);
  });

  it('rejecting stores the reason, is audited and changes nothing', async () => {
    await seedCt018();
    await extraction().run({ actor: 'test' });
    const before = await exCodes('CT-018');
    const [a] = await q('SELECT id, version FROM audit.extraction ORDER BY id');
    const r = await approval().reject(BigInt(a.id), a.version, 'gestor', 'Data não confere com o aditivo assinado');
    expect(r).toMatchObject({ status: 'REJECTED', recalculated: false });
    expect(await q('SELECT status, reject_reason FROM audit.extraction WHERE id = $1', [a.id])).toEqual([{ status: 'REJECTED', reject_reason: 'Data não confere com o aditivo assinado' }]);
    expect(await count('approved_event')).toBe(0);
    expect(await exCodes('CT-018')).toEqual(before);
    expect(await count('audit_log', "action = 'EXTRACTION_REJECTED'")).toBe(1);
  });
});

describe('incremental cache: (document, text hash, prompt version, model)', () => {
  it('a second run makes no call; a changed text or model reprocesses only what changed', async () => {
    await seedCt018();
    const client = new MockGeminiClient();
    await extraction(client).run({ actor: 'test' });
    expect(client.calls).toBe(2);

    const again = await extraction(client).run({ actor: 'test' });
    expect(again).toMatchObject({ considered: 2, cached: 2, proposed: 0 });
    expect(client.calls).toBe(2);

    // the text of ONE document changes: only that one is reprocessed
    await db.admin.query("UPDATE src.tb_anexos_ged SET conteudo_extraido_txt = conteudo_extraido_txt || E'\\nRatificam-se as demais cláusulas.' WHERE id_anexo = 1802");
    await db.admin.query("UPDATE audit.contract SET source_hash = 'stale'");
    await ingestion().runAll('test');
    const afterEdit = await extraction(client).run({ actor: 'test' });
    expect(afterEdit).toMatchObject({ cached: 1, proposed: 1 });
    expect(client.calls).toBe(3);
    expect(await count('extraction', 'document_id = (SELECT id FROM audit.document WHERE source_id = 1802)')).toBe(2); // old and new hash

    // a different model: both documents are processed again
    const other = new MockGeminiClient({ model: 'another-model' });
    expect(await extraction(other).run({ actor: 'test' })).toMatchObject({ proposed: 2, cached: 0 });
    expect(other.calls).toBe(2);
  });
});

describe('resilience: an AI failure never blocks the deterministic audit', () => {
  const failing = (faults: MockFault[]) => new MockGeminiClient({ faults });

  it('a timeout leaves the document "extraction pending"; ingestion is unaffected; the next run retries', async () => {
    await seedCt018();
    const exceptionsBefore = await exCodes('CT-018');
    const client = failing(['timeout_total', 'timeout_total', 'timeout_total']); // all 3 attempts of the first document
    const s = await extraction(client).run({ actor: 'test' });
    expect(s).toMatchObject({ failed: 1, proposed: 1 });
    const pending = (await q("SELECT status, failure_reason, attempts, proposed_events FROM audit.extraction WHERE status = 'EXTRACTION_PENDING'"))[0];
    expect(pending.failure_reason).toContain('TIMEOUT_TOTAL');
    expect(pending.attempts).toBe(1);
    expect(pending.proposed_events).toEqual([]);

    await db.admin.query("UPDATE audit.contract SET source_hash = 'stale'");
    expect(await ingestion().runAll('test')).toMatchObject({ failed: [] });
    expect(await exCodes('CT-018')).toEqual(exceptionsBefore);

    const retry = await extraction(client).run({ actor: 'test' });
    expect(retry).toMatchObject({ proposed: 1, cached: 1, failed: 0 });
    expect(await count('extraction', "status = 'PENDING_REVIEW'")).toBe(2);
    expect((await q('SELECT attempts FROM audit.extraction WHERE failure_reason IS NULL ORDER BY attempts')).map((r) => r.attempts)).toEqual([1, 2]);
  });

  it('retries a recoverable error (429) with backoff and still succeeds', async () => {
    await seedCt018();
    const client = failing(['rate_limit', 'server_error']);
    const s = await extraction(client).run({ actor: 'test' });
    expect(s).toMatchObject({ proposed: 2, failed: 0 });
    expect(client.calls).toBe(4); // 2 failures + 1 success for the first document, 1 for the second
  });

  it('does not retry a rejected request (bad key / bad request)', async () => {
    await seedCt018();
    const client = failing(['bad_request']);
    const s = await extraction(client).run({ actor: 'test' });
    expect(s.failed).toBe(1);
    expect(client.calls).toBe(2); // 1 for the failed document (no retry), 1 for the other
    expect((await q("SELECT failure_reason FROM audit.extraction WHERE status = 'EXTRACTION_PENDING'"))[0].failure_reason).toContain('HTTP_400');
  });

  it('the circuit breaker opens after repeated failures and stops calling the service', async () => {
    await seedCt018();
    const client = failing(Array(20).fill('server_error'));
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 });
    const s = await extraction(client, LIMITS, breaker).run({ actor: 'test' });
    expect(s).toMatchObject({ failed: 2, proposed: 0 });
    expect(client.calls).toBe(3); // 3 attempts on the first document opened the breaker; the second was never sent
    expect(breaker.state).toBe('open');
    const reasons = (await q("SELECT failure_reason FROM audit.extraction ORDER BY id")).map((r) => r.failure_reason as string);
    expect(reasons[0]).toContain('HTTP_503');
    expect(reasons[1]).toContain('CIRCUIT_OPEN');
  });

  it('unusable JSON from the model is a failure to retry later, not data', async () => {
    await seedCt018();
    const s = await extraction(failing(['invalid_json'])).run({ actor: 'test' });
    expect(s).toMatchObject({ failed: 1, proposed: 1 });
    expect(await count('approved_event')).toBe(0);
  });
});

describe('AI output is never trusted: the quote must be literally in the document', () => {
  it.each([['fabricated_quote' as const, 'QUOTE_NOT_IN_TEXT'], ['wrong_date' as const, 'DATE_NOT_IN_QUOTE']])('%s is discarded (%s) and the extraction closes with no proposal', async (fault, reason) => {
    await seedCt018();
    const s = await extraction(new MockGeminiClient({ faults: [fault, fault] })).run({ actor: 'test' });
    expect(s).toMatchObject({ autoRejected: 2, proposed: 0 });
    const rows = await q('SELECT status, reject_reason, decided_by, proposed_events, discarded_fields FROM audit.extraction ORDER BY id');
    rows.forEach((r) => {
      expect(r).toMatchObject({ status: 'REJECTED', reject_reason: 'NO_VALID_PROPOSALS', decided_by: 'system:validation', proposed_events: [] });
      expect(r.discarded_fields[0].reason).toBe(reason);
    });
    expect(await count('approved_event')).toBe(0);
  });
});

describe('FinOps caps: tokens and cost per run', () => {
  it('beyond the token cap nothing is called; documents wait for the next run', async () => {
    await seedCt018();
    const client = new MockGeminiClient();
    const s = await extraction(client, { ...LIMITS, maxTokensPerRun: 100 }).run({ actor: 'test' });
    expect(s).toMatchObject({ deferredByBudget: 2, proposed: 0 });
    expect(client.calls).toBe(0);
    expect((await q('SELECT status, failure_reason FROM audit.extraction')).map((r) => [r.status, r.failure_reason])).toEqual([['EXTRACTION_PENDING', 'RUN_BUDGET_EXCEEDED'], ['EXTRACTION_PENDING', 'RUN_BUDGET_EXCEEDED']]);
    expect(await extraction(client).run({ actor: 'test' })).toMatchObject({ proposed: 2, deferredByBudget: 0 });
  });

  it('a cap that fits only one document processes it and defers the rest', async () => {
    await seedCt018();
    const client = new MockGeminiClient();
    const s = await extraction(client, { ...LIMITS, maxTokensPerRun: 2900 }).run({ actor: 'test' });
    expect(s).toMatchObject({ proposed: 1, deferredByBudget: 1 });
    expect(client.calls).toBe(1);
  });

  it('the cost cap works the same way', async () => {
    await seedCt018();
    const client = new MockGeminiClient();
    const s = await extraction(client, { ...LIMITS, maxCostUsdPerRun: 0.000001 }).run({ actor: 'test' });
    expect(s).toMatchObject({ deferredByBudget: 2 });
    expect(client.calls).toBe(0);
  });
});

describe('the parser wins over the AI, and a closed extraction cannot be approved', () => {
  it('an AI proposal of a type the parser already read is discarded', async () => {
    const text = 'O aditivo nº 1 produzirá efeitos financeiros a partir de 01/03/2025.\nO aditivo nº 1 produzirá efeitos financeiros a partir de 1º de abril de 2025.';
    await db.insertBundle(bundleFor('CT-P', 0, { documents: [doc(1, 'RESCISAO', text)] }));
    await ingestion().runAll('test');
    const s = await extraction().run({ actor: 'test' });
    expect(s).toMatchObject({ considered: 1, autoRejected: 1, proposed: 0 });
    expect((await q('SELECT discarded_fields FROM audit.extraction'))[0].discarded_fields[0].reason).toBe('ALREADY_UNDERSTOOD_BY_PARSER');
  });

  it('an extraction auto-rejected by validation (still at version 0) cannot be approved', async () => {
    await seedCt018();
    await extraction(new MockGeminiClient({ faults: ['fabricated_quote', 'fabricated_quote'] })).run({ actor: 'test' });
    const [a] = await q("SELECT id, version, status FROM audit.extraction ORDER BY id");
    expect(a).toMatchObject({ status: 'REJECTED', version: 0 });
    await expect(approval().approve(BigInt(a.id), a.version, 'gestor')).rejects.toMatchObject({ code: 'VERSION_CONFLICT', details: { currentStatus: 'REJECTED' } });
    expect(await count('approved_event')).toBe(0);
  });
});

describe('extractions are never shared between contracts', () => {
  const twin = (code: string, offset: number) =>
    bundleFor(code, offset, { contract: { vl_aditivo_1: '20000.00', vl_saldo_calculado: '120000.00' }, documents: [doc(1, 'ADITIVO', ADDENDUM_TEXT)] });

  async function twins() {
    await db.insertBundle(twin('CT-A', 0));
    await db.insertBundle(twin('CT-B', 10));
    await ingestion().runAll('test');
    await extraction().run({ actor: 'test' });
  }

  it('two contracts with identical attachment text get two independent extractions', async () => {
    await twins();
    const rows = await q("SELECT e.id, e.version, e.status, e.content_sha256, d.contract_code FROM audit.extraction e JOIN audit.document d ON d.id = e.document_id ORDER BY d.contract_code");
    expect(rows).toHaveLength(2);
    expect(rows[0].content_sha256).toBe(rows[1].content_sha256); // same text...
    expect(rows.map((r) => r.contract_code)).toEqual(['CT-A', 'CT-B']); // ...two extractions
    expect(rows.map((r) => r.status)).toEqual(['PENDING_REVIEW', 'PENDING_REVIEW']);
  });

  it('approving one does not affect the other contract', async () => {
    await twins();
    const [a, b] = await q("SELECT e.id, e.version FROM audit.extraction e JOIN audit.document d ON d.id = e.document_id ORDER BY d.contract_code");
    await approval().approve(BigInt(a.id), a.version, 'gestor');

    expect(await count('approved_event', "contract_code = 'CT-A'")).toBe(1);
    expect(await count('approved_event', "contract_code = 'CT-B'")).toBe(0);
    expect(await reviewCodes('CT-A')).toEqual([]);
    expect(await reviewCodes('CT-B')).toEqual(['ADDENDUM_WITHOUT_EFFECT_DATE', 'UNRECOGNIZED_DATE_TEXT']);
    expect((await q("SELECT effective_date::text AS d, origin FROM audit.contract_event WHERE contract_code = 'CT-A' AND type = 'VALUE_ADDENDUM' AND superseded_at IS NULL"))[0]).toEqual({ d: '2025-03-01', origin: 'AI_APPROVED' });
    expect((await q("SELECT effective_date::text AS d, origin FROM audit.contract_event WHERE contract_code = 'CT-B' AND type = 'VALUE_ADDENDUM' AND superseded_at IS NULL"))[0]).toEqual({ d: '2025-01-01', origin: 'STRUCTURED_SOURCE' });
    expect((await q('SELECT status, version FROM audit.extraction WHERE id = $1', [b.id]))[0]).toEqual({ status: 'PENDING_REVIEW', version: 0 });

    // B is still approvable on its own, independently
    await approval().approve(BigInt(b.id), b.version, 'gestor');
    expect(await count('approved_event')).toBe(2);
  });

  it('rejecting one leaves the other pending', async () => {
    await twins();
    const [a, b] = await q("SELECT e.id, e.version FROM audit.extraction e JOIN audit.document d ON d.id = e.document_id ORDER BY d.contract_code");
    await approval().reject(BigInt(a.id), a.version, 'gestor', 'sem lastro');
    expect((await q('SELECT status FROM audit.extraction WHERE id = $1', [b.id]))[0].status).toBe('PENDING_REVIEW');
  });

  it('the database key is (document, text hash, prompt version, model)', async () => {
    await twins();
    const [row] = await q('SELECT document_id, content_sha256, prompt_version, model FROM audit.extraction ORDER BY id LIMIT 1');
    const dup = () => db.admin.query(
      `INSERT INTO audit.extraction (document_id, content_sha256, prompt_version, model, status, proposed_events, discarded_fields, updated_at)
       VALUES ($1, $2, $3, $4, 'EXTRACTION_PENDING', '[]', '[]', now())`,
      [row.document_id, row.content_sha256, row.prompt_version, row.model],
    );
    await expect(dup()).rejects.toMatchObject({ code: '23505' });
    // a different prompt version or model for the same document is a different key
    await expect(db.admin.query(
      `INSERT INTO audit.extraction (document_id, content_sha256, prompt_version, model, status, proposed_events, discarded_fields, updated_at)
       VALUES ($1, $2, 'v2', $3, 'EXTRACTION_PENDING', '[]', '[]', now())`, [row.document_id, row.content_sha256, row.model])).resolves.toBeDefined();
  });
});

describe('concurrent approvals: optimistic lock (version) + UNIQUE', () => {
  const settle = async (calls: Promise<unknown>[]) => {
    const results = await Promise.allSettled(calls);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map((r) => r.reason);
    return { ok, failed };
  };

  it('10 parallel approvals of the same version: exactly one wins, the other nine get 409', async () => {
    await seedCt018();
    await extraction().run({ actor: 'test' });
    const [a] = await q('SELECT id, version FROM audit.extraction ORDER BY id');
    const { ok, failed } = await settle(Array.from({ length: 10 }, (_, i) => approval().approve(BigInt(a.id), a.version, `gestor-${i}`)));
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(9);
    failed.forEach((e) => expect(e).toMatchObject({ code: 'VERSION_CONFLICT', status: 409 }));
    expect(await count('approved_event')).toBe(1); // the events were created once, not ten times
    expect((await q('SELECT status, version FROM audit.extraction WHERE id = $1', [a.id]))[0]).toEqual({ status: 'APPROVED', version: 1 });
    expect(await count('audit_log', "action = 'EXTRACTION_APPROVED'")).toBe(1);
  });

  it('approve and reject racing: one decision stands', async () => {
    await seedCt018();
    await extraction().run({ actor: 'test' });
    const [a] = await q('SELECT id, version FROM audit.extraction ORDER BY id');
    const calls = Array.from({ length: 6 }, (_, i) => (i % 2 === 0 ? approval().approve(BigInt(a.id), a.version, 'g') : approval().reject(BigInt(a.id), a.version, 'g', 'motivo')));
    const { ok, failed } = await settle(calls);
    expect(ok).toHaveLength(1);
    failed.forEach((e) => expect(e).toBeInstanceOf(DomainError));
    const row = (await q('SELECT status FROM audit.extraction WHERE id = $1', [a.id]))[0].status;
    expect(await count('approved_event')).toBe(row === 'APPROVED' ? 1 : 0);
  });

  it('a stale version, an already decided extraction and an unknown id are reported precisely', async () => {
    await seedCt018();
    await extraction().run({ actor: 'test' });
    const [a] = await q('SELECT id, version FROM audit.extraction ORDER BY id');
    await approval().approve(BigInt(a.id), a.version, 'g');
    await expect(approval().approve(BigInt(a.id), a.version, 'g')).rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409, details: { currentStatus: 'APPROVED', currentVersion: 1 } });
    await expect(approval().reject(BigInt(a.id), 1, 'g', 'tarde demais')).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(approval().approve(999999n, 0, 'g')).rejects.toMatchObject({ code: 'EXTRACTION_NOT_FOUND', status: 404 });
  });

  it('parallel extraction runs for the same documents create one extraction each', async () => {
    await seedCt018();
    await Promise.all(Array.from({ length: 4 }, () => extraction().run({ actor: 'test' })));
    expect(await count('extraction')).toBe(2);
  });
});
