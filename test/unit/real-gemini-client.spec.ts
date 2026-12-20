import { AiHttpError, AiInvalidOutputError, AiNetworkError, AiTimeoutError } from '../../src/infra/ai/errors';
import { RealGeminiClient } from '../../src/infra/ai/real-gemini-client';
import { MockGeminiClient } from '../../src/infra/ai/mock-gemini-client';
import { costUsd, DEFAULT_PRICING, estimateInputTokens } from '../../src/infra/ai/cost';

// Built at runtime so the source never contains a string that looks like a real key (see secrets.spec.ts).
const KEY = ['AIza', 'Sy-fake-key-0123456789abcdefghijklmnopq'].join('');
const sse = (...chunks: object[]) => chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('');
const answer = (events: object[]) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ events }) }] } }] });
const usage = { usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 10 } };

const streamOf = (parts: string[], opts: { hangAfter?: boolean; delayFirst?: boolean } = {}, signal?: AbortSignal) =>
  new ReadableStream<Uint8Array>({
    async start(controller) {
      const enc = new TextEncoder();
      const wait = (signal?: AbortSignal) => new Promise<void>((_, rej) => signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
      try {
        if (opts.delayFirst) await wait(signal);
        for (const p of parts) controller.enqueue(enc.encode(p));
        if (opts.hangAfter) await wait(signal);
        controller.close();
      } catch (e) { controller.error(e); }
    },
  });

const client = (fetchImpl: typeof fetch, over: Partial<ConstructorParameters<typeof RealGeminiClient>[0]> = {}) =>
  new RealGeminiClient({ apiKey: KEY, model: 'gemini-3.5-flash-lite', firstChunkTimeoutMs: 50, totalTimeoutMs: 200, fetchImpl, ...over });

describe('RealGeminiClient (plain fetch, streaming)', () => {
  it('sends the key only in a header, asks for structured output, and returns events with token usage', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const f: typeof fetch = async (url, init) => {
      seen = { url: String(url), init: init as RequestInit };
      return new Response(streamOf([sse(answer([{ type: 'SUSPENSION', startDate: '2025-02-12', endDate: '2025-02-20', quote: 'entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025' }]), usage)]), { status: 200 });
    };
    const r = await client(f).extract('texto');
    expect(r.events).toEqual([{ type: 'SUSPENSION', startDate: '2025-02-12', endDate: '2025-02-20', addendumIndex: null, quote: 'entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025' }]);
    expect(r.usage).toEqual({ inputTokens: 120, outputTokens: 40 }); // output includes thinking tokens
    expect(seen!.url).toContain('/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse');
    expect(seen!.url).not.toContain(KEY);
    expect((seen!.init.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
    const body = JSON.parse(seen!.init.body as string);
    expect(body.generationConfig).toMatchObject({ temperature: 0, responseMimeType: 'application/json' });
    expect(body.generationConfig.responseSchema.properties.events).toBeDefined();
    expect(body.contents[0].parts[0].text).toContain('<document>\ntexto\n</document>');
  });

  it('reassembles an answer split across several chunks and across a chunk boundary', async () => {
    const full = sse({ candidates: [{ content: { parts: [{ text: '{"events":' }] } }] }, { candidates: [{ content: { parts: [{ text: '[]}' }] } }] }, usage);
    const f: typeof fetch = async () => new Response(streamOf([full.slice(0, 40), full.slice(40, 90), full.slice(90)]), { status: 200 });
    expect((await client(f).extract('x')).events).toEqual([]);
  });

  it('first-chunk timeout: nothing arrives in time', async () => {
    const f: typeof fetch = async (_u, init) => new Response(streamOf([sse(answer([]))], { delayFirst: true }, (init as RequestInit).signal as AbortSignal), { status: 200 });
    await expect(client(f).extract('x')).rejects.toMatchObject({ name: 'AiTimeoutError', phase: 'first_chunk', recoverable: true });
  });

  it('total timeout: the first chunk arrives but the stream never ends', async () => {
    const f: typeof fetch = async (_u, init) => new Response(streamOf([sse({ candidates: [{ content: { parts: [{ text: '{"ev' }] } }] })], { hangAfter: true }, (init as RequestInit).signal as AbortSignal), { status: 200 });
    await expect(client(f).extract('x')).rejects.toMatchObject({ name: 'AiTimeoutError', phase: 'total' });
  });

  it.each([[429, true], [500, true], [503, true], [408, true], [400, false], [401, false], [403, false], [404, false]])('HTTP %i is recoverable=%s', async (status, rec) => {
    const f: typeof fetch = async () => new Response(`{"error":"boom ${KEY}"}`, { status });
    const err = await client(f).extract('x').catch((e) => e);
    expect(err).toBeInstanceOf(AiHttpError);
    expect(err.recoverable).toBe(rec);
    expect(err.message).not.toContain(KEY);
    expect(err.message).toContain('[REDACTED]');
  });

  it('a network failure is recoverable and never leaks the key', async () => {
    const f: typeof fetch = async () => { throw new TypeError(`fetch failed for key=${KEY}`); };
    const err = await client(f).extract('x').catch((e) => e);
    expect(err).toBeInstanceOf(AiNetworkError);
    expect(err.recoverable).toBe(true);
    expect(err.message).not.toContain(KEY);
  });

  it.each([
    ['not JSON', sse({ candidates: [{ content: { parts: [{ text: 'sorry, I cannot' }] } }] })],
    ['wrong shape', sse({ candidates: [{ content: { parts: [{ text: '{"events":[{"type":"OTHER","startDate":"x","quote":"q"}]}' }] } }] })],
    ['empty answer', sse({ candidates: [] })],
  ])('unusable output (%s) is a non-recoverable invalid-output error', async (_n, body) => {
    const f: typeof fetch = async () => new Response(streamOf([body]), { status: 200 });
    const err = await client(f).extract('x').catch((e) => e);
    expect(err).toBeInstanceOf(AiInvalidOutputError);
    expect(err.recoverable).toBe(false);
  });
});

describe('MockGeminiClient', () => {
  const doc = 'TERMO ADITIVO Nº 2\nO presente Termo produzirá efeitos financeiros a partir de 1º de março de 2025.\nFica suspensa a execução dos serviços entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025.\nData de corte: 31 de julho de 2025.';
  it('reads long-form wordings the deterministic parser cannot, with literal quotes', async () => {
    const r = await new MockGeminiClient().extract(doc);
    expect(r.events.map((e) => [e.type, e.startDate, e.endDate, e.addendumIndex])).toEqual([
      ['ADDENDUM_EFFECT', '2025-03-01', null, 2], ['SUSPENSION', '2025-02-12', '2025-02-20', null], ['TERMINATION', '2025-07-31', null, null],
    ]);
    r.events.forEach((e) => expect(doc.includes(e.quote)).toBe(true));
  });
  it('scripted faults are consumed one per call', async () => {
    const m = new MockGeminiClient({ faults: ['rate_limit', 'timeout_total', 'invalid_json'] });
    await expect(m.extract(doc)).rejects.toBeInstanceOf(AiHttpError);
    await expect(m.extract(doc)).rejects.toBeInstanceOf(AiTimeoutError);
    await expect(m.extract(doc)).rejects.toBeInstanceOf(AiInvalidOutputError);
    expect((await m.extract(doc)).events.length).toBe(3);
    expect(m.calls).toBe(4);
  });
});

describe('cost estimate', () => {
  it('estimates input tokens conservatively and prices with the configured (estimated) rates', () => {
    expect(estimateInputTokens('x'.repeat(4000))).toBe(1000 + 450);
    expect(costUsd({ inputTokens: 1_000_000, outputTokens: 1_000_000 }, DEFAULT_PRICING)).toBeCloseTo(2.8, 10);
    expect(costUsd({ inputTokens: 1000, outputTokens: 500 }, { inputPerMillion: 0.3, outputPerMillion: 2.5 })).toBeCloseTo(0.00155, 10);
  });
});
