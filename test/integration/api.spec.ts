import { MockFault, MockGeminiClient } from '../../src/infra/ai/mock-gemini-client';
import { SEED } from '../../seed/data';
import { openTestDb, TestDb } from '../support/db';
import { startApi, TestApi } from '../support/app';
import { RuleEngine } from '../../src/core/rules/engine';
import { defaultRegistry } from '../../src/core/rules/registry';
import { IngestionService } from '../../src/modules/ingestion/ingestion.service';

let db: TestDb;
let api: TestApi;
let manager: string;
let analyst: string;

const ingestAll = () => new IngestionService(db.prisma, new RuleEngine(defaultRegistry()), '2026-12-19').runAll('test');

async function boot(overrides: Parameters<typeof startApi>[1] = {}, contracts = ['CT-001', 'CT-009', 'CT-018']) {
  await db.reset();
  for (const s of SEED.filter((x) => contracts.includes(x.bundle.contract.cd_contrato))) await db.insertBundle(s.bundle);
  await ingestAll();
  api = await startApi(db, overrides);
  manager = await api.login('manager');
  analyst = await api.login('analyst');
}

beforeAll(() => { db = openTestDb(); });
afterAll(async () => { await db.close(); });
afterEach(async () => { await api?.close(); });

describe('authentication and roles', () => {
  beforeEach(() => boot());

  it('/health is public; everything else needs a token', async () => {
    expect((await api.call('GET', '/health')).status).toBe(200);
    const r = await api.call('GET', '/contracts');
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ codigo: 'UNAUTHENTICATED', mensagem: expect.stringContaining('Autenticação necessária'), detalhes: {} });
  });

  it('rejects garbage, tampered and wrongly-prefixed tokens', async () => {
    expect((await api.call('GET', '/contracts', { token: 'abc' })).status).toBe(401);
    expect((await api.call('GET', '/contracts', { token: `${manager}x` })).status).toBe(401);
    const res = await fetch(`${api.url}/contracts`, { headers: { authorization: `Basic ${manager}` } });
    expect(res.status).toBe(401);
  });

  it('login fails with the same answer for a wrong password and an unknown user', async () => {
    const a = await api.call('POST', '/auth/login', { body: { username: 'manager', password: 'wrong-password' } });
    const b = await api.call('POST', '/auth/login', { body: { username: 'ghost', password: 'wrong-password' } });
    expect(a.status).toBe(401);
    expect(a.body).toEqual(b.body);
    expect(a.body).toMatchObject({ codigo: 'INVALID_CREDENTIALS', mensagem: 'Usuário ou senha inválidos.' });
  });

  it('login with a malformed body is a 422, not a crash', async () => {
    const r = await api.call('POST', '/auth/login', { body: { username: 1 } });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('INVALID_REQUEST');
    expect(r.body.detalhes.campos.length).toBeGreaterThan(0);
  });

  it('an expired token is refused', async () => {
    await api.close();
    api = await startApi(db, { nowSeconds: () => 1_000 });
    const old = await api.login('manager');
    await api.close();
    api = await startApi(db, { nowSeconds: () => 1_000 + 9 * 3600 });
    expect((await api.call('GET', '/contracts', { token: old })).status).toBe(401);
  });

  it('an analyst can read but not approve, reject, run extraction or ingestion (403); a manager can', async () => {
    expect((await api.call('GET', '/contracts', { token: analyst })).status).toBe(200);
    for (const [method, path, body] of [
      ['POST', '/extractions/1/approve', { version: 0 }], ['POST', '/extractions/1/reject', { version: 0, reason: 'xxx' }],
      ['POST', '/extractions/run', {}], ['POST', '/ingestion/run', {}],
    ] as const) {
      const r = await api.call(method, path, { token: analyst, body });
      expect([method, path, r.status, r.body.codigo]).toEqual([method, path, 403, 'FORBIDDEN_ROLE']);
    }
    expect((await api.call('POST', '/ingestion/run', { token: manager })).status).toBe(201);
  });
});

describe('reading the audit', () => {
  beforeEach(() => boot());

  it('lists contracts with counts of what is open', async () => {
    const r = await api.call('GET', '/contracts', { token: analyst });
    expect(r.body.map((c: { code: string }) => c.code)).toEqual(['CT-001', 'CT-009', 'CT-018']);
    expect(r.body.find((c: { code: string }) => c.code === 'CT-001')).toMatchObject({ openExceptions: 0, openManualReviews: 0 });
    expect(r.body.find((c: { code: string }) => c.code === 'CT-009').openExceptions).toBe(1);
    expect(r.body.find((c: { code: string }) => c.code === 'CT-018').openManualReviews).toBe(3);
    expect((await api.call('GET', '/contracts?category=WORKS', { token: analyst })).body.every((c: { category: string }) => c.category === 'WORKS')).toBe(true);
  });

  it('a missing contract is a 404 in pt-BR', async () => {
    const r = await api.call('GET', '/contracts/NOPE', { token: analyst });
    expect(r).toMatchObject({ status: 404, body: { codigo: 'CONTRACT_NOT_FOUND', mensagem: 'Contrato não encontrado.' } });
    expect((await api.call('GET', '/contracts/NOPE/balance', { token: analyst })).status).toBe(404);
    expect((await api.call('GET', '/nope', { token: analyst })).body.codigo).toBe('ROUTE_NOT_FOUND');
  });

  it('exposes the balance with the invoice that broke the ceiling as evidence', async () => {
    const b = (await api.call('GET', '/contracts/CT-009/balance', { token: analyst })).body;
    expect(b.exceeded).toBe(true);
    expect(b.balanceCents).toBeLessThan(0);
    expect(b.exceptionId).not.toBeNull();
    const ex = (await api.call('GET', '/exceptions?contract=CT-009&code=BALANCE_EXCEEDED', { token: analyst })).body[0];
    expect(ex).toMatchObject({ code: 'BALANCE_EXCEEDED', status: 'PENDING', version: 0, description: expect.stringContaining('Saldo') });
    expect(ex.impactCents).toBe(-b.balanceCents);
  });

  it('returns the contract state on a given EXECUTION date', async () => {
    const q = async (d: string) => (await api.call('GET', `/contracts/CT-018/state?executionDate=${d}`, { token: analyst })).body;
    expect((await q('2025-02-15')).status).toBe('IN_FORCE'); // suspension is only in text the parser does not read yet
    expect((await api.call('GET', '/contracts/CT-018/state', { token: analyst })).status).toBe(422);
    for (const bad of ['2025-02-30', '19/12/2026', 'x']) expect((await api.call('GET', `/contracts/CT-018/state?executionDate=${bad}`, { token: analyst })).body.codigo).toBe('INVALID_REQUEST');
  });

  it('lists the manual review queue with pt-BR descriptions', async () => {
    const r = (await api.call('GET', '/manual-review?contract=CT-018', { token: analyst })).body;
    expect(r.map((x: { code: string }) => x.code).sort()).toEqual(['ADDENDUM_WITHOUT_EFFECT_DATE', 'UNRECOGNIZED_DATE_TEXT', 'UNRECOGNIZED_DATE_TEXT']);
    r.forEach((x: { description: string }) => expect(x.description.length).toBeGreaterThan(5));
  });

  it('rejects invalid ids and filters with a 422', async () => {
    expect((await api.call('GET', '/extractions/abc', { token: analyst })).status).toBe(422);
    expect((await api.call('GET', '/exceptions?status=BOGUS', { token: analyst })).status).toBe(422);
  });
});

describe('validation errors over HTTP are pt-BR and keep their shape', () => {
  beforeEach(() => boot());
  const ENGLISH = /\b(expected|received|invalid|input|required|string|number|undefined|null|too|small|big|must|match|pattern|unrecognized|key|keys|option|options|characters|least|most|have|be|the|is|are|not|field|value|object|array|boolean|integer|int|to|of|at|than|greater|less|equal|format)\b/i;
  const campos = async (method: string, path: string, body: unknown, token = manager) => {
    const r = await api.call(method, path, { token, body });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ codigo: 'INVALID_REQUEST', mensagem: expect.any(String) });
    for (const c of r.body.detalhes.campos) {
      expect(Object.keys(c).sort()).toEqual(['campo', 'problema']);
      expect([c.campo, c.problema.replace(/\b[A-Z][A-Z_]+\b/g, '').match(ENGLISH)]).toEqual([c.campo, null]);
    }
    return r.body.detalhes.campos as { campo: string; problema: string }[];
  };

  it('missing field, wrong type, empty string', async () => {
    expect(await campos('POST', '/auth/login', {})).toEqual([{ campo: 'username', problema: 'campo obrigatório' }, { campo: 'password', problema: 'campo obrigatório' }]);
    expect(await campos('POST', '/auth/login', { username: 5, password: '' }, '')).toEqual([{ campo: 'username', problema: 'deve ser um texto' }, { campo: 'password', problema: 'não pode ser vazio' }]);
  });
  it('short string, number out of range, invalid enum, unknown field', async () => {
    const r = await campos('POST', '/exceptions/1/decision', { decision: 'MAYBE', reason: 'ab', version: -1, extra: true });
    expect(r).toEqual(expect.arrayContaining([
      { campo: 'decision', problema: 'valor inválido: use um de CONFIRM, DISMISS' },
      { campo: 'reason', problema: 'muito curto: use pelo menos 3 caracteres' },
      { campo: 'version', problema: 'deve ser maior ou igual a 0' },
      { campo: 'extra', problema: 'campo desconhecido' },
    ]));
  });
  it('non-integer version and invalid format', async () => {
    expect(await campos('POST', '/extractions/1/approve', { version: 1.5 })).toEqual([{ campo: 'version', problema: 'deve ser um número inteiro' }]);
    expect(await campos('POST', '/extractions/run', { contract: 'CT 018!' })).toEqual([{ campo: 'contract', problema: 'formato inválido' }]);
  });
  it('hand-written checks (ids, dates, filters) use the same shape and language', async () => {
    const get = async (path: string) => (await api.call('GET', path, { token: analyst })).body.detalhes.campos;
    expect(await get('/extractions/abc')).toEqual([{ campo: 'id', problema: 'deve ser um número inteiro positivo' }]);
    expect(await get('/contracts/CT-001/state?executionDate=2025-02-30')).toEqual([{ campo: 'executionDate', problema: 'use uma data válida no formato AAAA-MM-DD' }]);
    expect((await get('/exceptions?status=BOGUS'))[0].problema).toBe('valor inválido: use um de PENDING, CONFIRMED, DISMISSED');
  });
});

describe('balance and state come from the consolidated data', () => {
  beforeEach(() => boot({}, ['CT-006', 'CT-009', 'CT-018']));

  it('the balance links the exception also when it is EXTENSION_WITHOUT_FUNDS', async () => {
    const b = (await api.call('GET', '/contracts/CT-006/balance', { token: analyst })).body;
    const ex = (await api.call('GET', '/exceptions?contract=CT-006&code=EXTENSION_WITHOUT_FUNDS', { token: analyst })).body[0];
    expect(b.exceeded).toBe(true);
    expect(ex).toBeDefined();
    expect(b.exceptionId).toBe(ex.id);
    const nine = (await api.call('GET', '/contracts/CT-009/balance', { token: analyst })).body;
    expect(nine.exceptionId).not.toBeNull(); // BALANCE_EXCEEDED still linked
  });

  it('/state agrees with /timeline and /balance even if the source changes before the next ingestion', async () => {
    const before = (await api.call('GET', '/contracts/CT-009/state?executionDate=2025-06-01', { token: analyst })).body;
    await db.admin.query("UPDATE src.tb_contratos_mestre SET vl_teto_inicial = '999999999.00', dt_fim_orig = '01/01/2025' WHERE cd_contrato = 'CT-009'");
    const after = (await api.call('GET', '/contracts/CT-009/state?executionDate=2025-06-01', { token: analyst })).body;
    expect(after).toEqual(before); // still the consolidated view, not the new source
    expect(after.ceilingCents).toBe((await api.call('GET', '/contracts/CT-009/balance', { token: analyst })).body.ceilingCents);
    await api.call('POST', '/ingestion/run', { token: manager });
    const reingested = (await api.call('GET', '/contracts/CT-009/state?executionDate=2025-06-01', { token: analyst })).body;
    expect(reingested.ceilingCents).not.toBe(before.ceilingCents); // now it follows the new source
  });
});

describe('human decision on an exception', () => {
  beforeEach(() => boot());
  const first = async () => (await api.call('GET', '/exceptions?contract=CT-009', { token: manager })).body[0];

  it('records the decision, bumps the version and is audited; a repeated decision is a 409', async () => {
    const ex = await first();
    const ok = await api.call('POST', `/exceptions/${ex.id}/decision`, { token: analyst, body: { decision: 'CONFIRM', reason: 'Conferido com o contrato', version: ex.version } });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: 'CONFIRMED', version: 1 });
    const again = await api.call('POST', `/exceptions/${ex.id}/decision`, { token: manager, body: { decision: 'DISMISS', reason: 'mudei de ideia', version: ex.version } });
    expect(again).toMatchObject({ status: 409, body: { codigo: 'VERSION_CONFLICT', detalhes: { currentStatus: 'CONFIRMED', currentVersion: 1 } } });
    expect((await first()).decision).toMatchObject({ decision: 'CONFIRM', reason: 'Conferido com o contrato', decidedBy: 'analyst' });
    expect(Number((await db.admin.query("SELECT count(*) FROM audit.audit_log WHERE action = 'EXCEPTION_CONFIRMED'")).rows[0].count)).toBe(1);
  });

  it('a human decision survives a re-ingestion', async () => {
    const ex = await first();
    await api.call('POST', `/exceptions/${ex.id}/decision`, { token: manager, body: { decision: 'DISMISS', reason: 'falso positivo', version: ex.version } });
    await db.admin.query("UPDATE audit.contract SET source_hash = 'stale'");
    await api.call('POST', '/ingestion/run', { token: manager });
    expect(await first()).toMatchObject({ status: 'DISMISSED', decision: { reason: 'falso positivo' } });
  });

  it('requires a reason and a valid decision', async () => {
    const ex = await first();
    for (const body of [{ decision: 'CONFIRM', reason: '', version: 0 }, { decision: 'MAYBE', reason: 'xxxx', version: 0 }, { decision: 'CONFIRM', reason: 'xxxx' }]) {
      expect((await api.call('POST', `/exceptions/${ex.id}/decision`, { token: manager, body })).status).toBe(422);
    }
    expect((await api.call('POST', '/exceptions/999999/decision', { token: manager, body: { decision: 'CONFIRM', reason: 'xxxx', version: 0 } })).body.codigo).toBe('EXCEPTION_NOT_FOUND');
  });

  it('10 parallel decisions: exactly one wins, nine get 409, one decision row', async () => {
    const ex = await first();
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      api.call('POST', `/exceptions/${ex.id}/decision`, { token: manager, body: { decision: i % 2 ? 'CONFIRM' : 'DISMISS', reason: `decisão ${i}`, version: ex.version } })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(9);
    expect(Number((await db.admin.query('SELECT count(*) FROM audit.exception_decision')).rows[0].count)).toBe(1);
  });
});

describe('AI extraction through the API', () => {
  const run = async (faults: MockFault[] = []) => {
    await boot({ gemini: new MockGeminiClient({ faults }) });
    return (await api.call('POST', '/extractions/run', { token: manager, body: {} })).body;
  };

  it('runs, lists proposals for review, and approval recalculates the contract', async () => {
    const summary = await run();
    expect(summary).toMatchObject({ considered: 2, proposed: 2, failed: 0 });
    const list = (await api.call('GET', '/extractions?status=PENDING_REVIEW', { token: analyst })).body;
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ contract: 'CT-018', status: 'PENDING_REVIEW', version: 0, model: expect.stringContaining('mock') });
    expect(list[0].proposedEvents[0].quote.length).toBeGreaterThan(8);

    for (const x of list) {
      const r = await api.call('POST', `/extractions/${x.id}/approve`, { token: manager, body: { version: x.version } });
      expect(r).toMatchObject({ status: 201, body: { status: 'APPROVED', version: 1, recalculated: true } });
    }
    const codes = (await api.call('GET', '/exceptions?contract=CT-018', { token: analyst })).body.map((e: { code: string }) => e.code).sort();
    expect(codes).toEqual(['BALANCE_EXCEEDED', 'EXECUTION_DURING_SUSPENSION']);
    expect((await api.call('GET', '/manual-review?contract=CT-018', { token: analyst })).body).toEqual([]);
    const tl = (await api.call('GET', '/contracts/CT-018/timeline', { token: analyst })).body;
    expect(tl.filter((e: { origin: string }) => e.origin === 'AI_APPROVED').map((e: { type: string }) => e.type).sort()).toEqual(['SUSPENSION', 'VALUE_ADDENDUM']);
    expect((await api.call('GET', '/contracts/CT-018/state?executionDate=2025-02-15', { token: analyst })).body).toMatchObject({ status: 'SUSPENDED', statusLabel: expect.any(String) });
  });

  it('reject needs a reason and leaves everything as it was', async () => {
    await run();
    const [x] = (await api.call('GET', '/extractions?status=PENDING_REVIEW', { token: analyst })).body;
    expect((await api.call('POST', `/extractions/${x.id}/reject`, { token: manager, body: { version: 0 } })).status).toBe(422);
    const r = await api.call('POST', `/extractions/${x.id}/reject`, { token: manager, body: { version: 0, reason: 'Data não confere' } });
    expect(r.body).toMatchObject({ status: 'REJECTED', version: 1 });
    expect((await api.call('GET', `/extractions/${x.id}`, { token: analyst })).body).toMatchObject({ status: 'REJECTED', rejectReason: 'Data não confere', decidedBy: 'manager' });
  });

  it('10 parallel approvals over HTTP: one 201, nine 409', async () => {
    await run();
    const [x] = (await api.call('GET', '/extractions?status=PENDING_REVIEW', { token: analyst })).body;
    const rs = await Promise.all(Array.from({ length: 10 }, () => api.call('POST', `/extractions/${x.id}/approve`, { token: manager, body: { version: x.version } })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    const losers = rs.filter((r) => r.status === 409);
    expect(losers).toHaveLength(9);
    losers.forEach((l) => expect(l.body.codigo).toBe('VERSION_CONFLICT'));
  });

  it('an AI outage is a 503 in pt-BR, loses nothing, and reads keep working', async () => {
    await boot({ gemini: new MockGeminiClient({ faults: Array(12).fill('server_error') }) });
    const r = await api.call('POST', '/extractions/run', { token: manager, body: {} });
    expect(r).toMatchObject({ status: 503, body: { codigo: 'AI_UNAVAILABLE', detalhes: { resumo: { considered: 2, failed: 2, proposed: 0 } } } });
    expect(r.body.mensagem).toContain('indisponível');
    expect((await api.call('GET', '/extractions?status=EXTRACTION_PENDING', { token: analyst })).body).toHaveLength(2);
    expect((await api.call('GET', '/contracts', { token: analyst })).status).toBe(200);
    expect((await api.call('GET', '/exceptions?contract=CT-009', { token: analyst })).body).toHaveLength(1);
  });

  it('a partial failure is NOT a 503: the run reports what worked and what is pending', async () => {
    const summary = await run(['timeout_total', 'timeout_total', 'timeout_total']);
    expect(summary).toMatchObject({ considered: 2, failed: 1, proposed: 1 });
  });

  it('an unexpected bug becomes a generic 500 and never leaks internals', async () => {
    await boot({ gemini: { model: 'broken', extract: async () => { throw new Error('secret internal detail postgres://user:pw@host'); } } });
    const r = await api.call('POST', '/extractions/run', { token: manager, body: {} });
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ codigo: 'INTERNAL_ERROR', mensagem: 'Erro interno. Tente novamente mais tarde.', detalhes: {} });
    expect(JSON.stringify(r.body)).not.toContain('secret');
  });

  it('approving an unknown extraction is a 404', async () => {
    await run();
    expect((await api.call('POST', '/extractions/999999/approve', { token: manager, body: { version: 0 } })).body.codigo).toBe('EXTRACTION_NOT_FOUND');
  });
});
