import { OpenAPIObject } from '@nestjs/swagger';
import { buildOpenApi } from '../../src/http/docs';
import { openTestDb, TestDb } from '../support/db';
import { startApi, TestApi } from '../support/app';

let db: TestDb;
let api: TestApi;
let doc: OpenAPIObject;

type Op = { summary?: string; tags?: string[]; security?: unknown[]; parameters?: { in: string; required?: boolean }[]; requestBody?: unknown; responses: Record<string, { content?: Record<string, { schema?: unknown }>; description?: string }>; 'x-roles'?: string[] };
const ops = (): { method: string; path: string; op: Op }[] =>
  Object.entries(doc.paths).flatMap(([path, item]) =>
    Object.entries(item as Record<string, Op>).filter(([m]) => ['get', 'post', 'put', 'patch', 'delete'].includes(m)).map(([method, op]) => ({ method: method.toUpperCase(), path, op })));
const PUBLIC = ['GET /health', 'POST /auth/login'];
const label = (o: { method: string; path: string }) => `${o.method} ${o.path}`;

beforeAll(async () => {
  db = openTestDb();
  await db.reset();
  api = await startApi(db);
  doc = buildOpenApi(api.app);
});
afterAll(async () => { await api.close(); await db.close(); });

describe('OpenAPI document: every route is fully documented', () => {
  it('documents all the routes the API serves', () => {
    expect(ops().map(label).sort()).toEqual([
      'GET /contracts', 'GET /contracts/{code}', 'GET /contracts/{code}/balance', 'GET /contracts/{code}/state', 'GET /contracts/{code}/timeline',
      'GET /exceptions', 'GET /extractions', 'GET /extractions/{id}', 'GET /health', 'GET /manual-review',
      'POST /auth/login', 'POST /exceptions/{id}/decision', 'POST /extractions/run', 'POST /extractions/{id}/approve',
      'POST /extractions/{id}/reject', 'POST /ingestion/run',
    ]);
  });

  it('every route has a summary and a tag', () => {
    const bad = ops().filter(({ op }) => !op.summary || op.summary.length < 8 || !op.tags?.length).map(label);
    expect(bad).toEqual([]);
  });

  it('every route except the two public ones declares Bearer auth and documents 401', () => {
    for (const o of ops()) {
      if (PUBLIC.includes(label(o))) continue;
      expect([label(o), JSON.stringify(o.op.security)]).toEqual([label(o), JSON.stringify([{ bearer: [] }])]);
      expect([label(o), Object.keys(o.op.responses).includes('401')]).toEqual([label(o), true]);
    }
    expect(doc.components?.securitySchemes).toMatchObject({ bearer: { type: 'http', scheme: 'bearer' } });
  });

  it('the public routes really are public (no auth required, none declared)', () => {
    for (const o of ops().filter((x) => PUBLIC.includes(label(x)))) expect(o.op.security ?? []).toEqual([]);
  });

  it('every route has a success response with a schema', () => {
    for (const o of ops()) {
      const ok = Object.entries(o.op.responses).filter(([c]) => c.startsWith('2'));
      expect([label(o), ok.length]).toEqual([label(o), 1]);
      const schema = ok[0][1].content?.['application/json']?.schema;
      expect([label(o), schema !== undefined]).toEqual([label(o), true]);
    }
  });

  it('every response schema referenced actually exists', () => {
    const text = JSON.stringify(doc);
    const refs = [...text.matchAll(/#\/components\/schemas\/(\w+)/g)].map((m) => m[1]);
    for (const r of new Set(refs)) expect([r, !!doc.components?.schemas?.[r]]).toEqual([r, true]);
  });

  it('every error response uses the { codigo, mensagem, detalhes } shape with an example', () => {
    for (const o of ops()) {
      for (const [code, res] of Object.entries(o.op.responses).filter(([c]) => !c.startsWith('2'))) {
        const schema = res.content?.['application/json']?.schema as { allOf?: unknown[]; example?: { codigo: string; mensagem: string } } | undefined;
        expect([label(o), code, JSON.stringify(schema?.allOf)]).toEqual([label(o), code, JSON.stringify([{ $ref: '#/components/schemas/ErrorDto' }])]);
        expect(schema?.example?.mensagem?.length ?? 0).toBeGreaterThan(5);
      }
    }
    expect(Object.keys((doc.components!.schemas as Record<string, { properties: object }>).ErrorDto.properties)).toEqual(['codigo', 'mensagem', 'detalhes']);
  });

  it('the expected errors are documented per kind of route', () => {
    for (const o of ops()) {
      const codes = Object.keys(o.op.responses);
      const has = (c: string, why: string) => expect([label(o), why, codes.includes(c)]).toEqual([label(o), why, true]);
      has('500', 'unexpected error');
      if (o.op['x-roles']) has('403', 'manager-only route');
      if (o.op.requestBody) has('422', 'has a body');
      if (o.op.parameters?.some((p) => p.in === 'query' && p.required)) has('422', 'required query param');
      if (o.op.parameters?.some((p) => p.in === 'path')) has('404', 'has a path param');
      if (/\/(decision|approve|reject)$/.test(o.path)) has('409', 'optimistic lock');
    }
    const run = ops().find((o) => label(o) === 'POST /extractions/run')!;
    expect(Object.keys(run.op.responses)).toContain('503'); // the AI outage
    expect(Object.keys(ops().find((o) => label(o) === 'POST /auth/login')!.op.responses)).toContain('401'); // wrong credentials
  });

  it('403 is documented exactly where the guard really enforces it (live probe as an analyst)', async () => {
    const analyst = await api.login('analyst');
    for (const o of ops().filter((x) => !PUBLIC.includes(label(x)))) {
      const url = o.path.replace('{code}', 'CT-001').replace('{id}', '1') + (o.path.endsWith('/state') ? '?executionDate=2025-01-01' : '');
      const r = await api.call(o.method, url, { token: analyst, body: o.method === 'POST' ? {} : undefined });
      const documented = !!o.op['x-roles'] && Object.keys(o.op.responses).includes('403');
      expect([label(o), 'guard says 403', r.status === 403]).toEqual([label(o), 'guard says 403', documented]);
    }
  });

  it('login flow is explained and request bodies have examples', () => {
    expect(doc.info.description).toContain('POST /auth/login');
    expect(doc.info.description).toContain('Authorize');
    const schemas = doc.components!.schemas as Record<string, { properties: Record<string, { example?: unknown }> }>;
    for (const name of ['LoginBody', 'DecisionBody', 'VersionBody', 'RejectBody']) {
      for (const [prop, def] of Object.entries(schemas[name].properties)) expect([name, prop, def.example !== undefined]).toEqual([name, prop, true]);
    }
  });

  it('serves the interactive page and the JSON document', async () => {
    const ui = await fetch(`${api.url}/docs`);
    expect(ui.status).toBe(200);
    const json = await (await fetch(`${api.url}/docs/json`)).json();
    expect(Object.keys(json.paths).length).toBe(Object.keys(doc.paths).length);
  });
});
