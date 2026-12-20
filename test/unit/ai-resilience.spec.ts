import { AiCircuitOpenError, AiHttpError, AiInvalidOutputError, AiNetworkError, AiTimeoutError } from '../../src/infra/ai/errors';
import { CircuitBreaker, withRetry } from '../../src/infra/ai/resilience';

// The fake sleep records the delay and yields to the event loop, so a retry loop that never stops cannot starve
// the test runner (and the mutation script's timeout can fire). It also stops runaway loops by itself.
const opts = (delays: number[] = []) => ({
  maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1000, random: () => 1,
  sleep: async (ms: number) => {
    delays.push(ms);
    if (delays.length > 20) throw new Error('safety guard: retrying without a limit');
    await new Promise((r) => setImmediate(r));
  },
});

/** Fails forever, but a plain Error (not retriable) once the allowed attempts are exceeded, so "no cap" cannot loop. */
const failsUntilOverLimit = (limit: number, make: () => Error) => {
  let calls = 0;
  return async () => { if (++calls > limit) throw new Error(`safety guard: ${calls} attempts, limit is ${limit}`); throw make(); };
};

describe('withRetry: backoff only for recoverable errors', () => {
  it('retries timeouts, 429, 5xx and network errors with exponential backoff, then succeeds', async () => {
    const delays: number[] = [];
    const errors = [new AiTimeoutError('total'), new AiHttpError(429, 'x')];
    let calls = 0;
    const r = await withRetry(async () => { calls++; if (errors.length) throw errors.shift(); return 'ok'; }, opts(delays));
    expect(r).toBe('ok');
    expect(calls).toBe(3);
    expect(delays).toEqual([100, 200]); // full jitter with random=1: the exponential ceiling
  });
  it('caps the delay and gives up after maxAttempts, rethrowing the last error', async () => {
    const delays: number[] = [];
    await expect(withRetry(failsUntilOverLimit(5, () => new AiNetworkError('down')), { ...opts(delays), maxAttempts: 5, maxDelayMs: 300 })).rejects.toBeInstanceOf(AiNetworkError);
    expect(delays).toEqual([100, 200, 300, 300]);
  });
  it.each([new AiHttpError(400, 'bad'), new AiHttpError(401, 'key'), new AiHttpError(404, 'model'), new AiInvalidOutputError('x'), new Error('bug')])(
    'does not retry %p',
    async (err) => {
      let calls = 0;
      await expect(withRetry(async () => { calls++; throw err; }, opts())).rejects.toBe(err);
      expect(calls).toBe(1);
    },
  );
  it('uses jitter between 0 and the ceiling', async () => {
    const delays: number[] = [];
    await withRetry(async (a) => { if (a < 2) throw new AiHttpError(503, 'x'); return 1; }, { ...opts(delays), random: () => 0.5 });
    expect(delays).toEqual([50]);
  });
});

describe('CircuitBreaker', () => {
  const make = () => {
    let t = 1000;
    const b = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000, now: () => t });
    return { b, advance: (ms: number) => { t += ms; } };
  };
  const fail = () => Promise.reject(new AiHttpError(503, 'down'));

  it('opens after N consecutive recoverable failures and then rejects without calling', async () => {
    const { b } = make();
    for (let i = 0; i < 3; i++) await expect(b.run(fail)).rejects.toBeInstanceOf(AiHttpError);
    expect(b.state).toBe('open');
    let called = false;
    await expect(b.run(async () => { called = true; })).rejects.toBeInstanceOf(AiCircuitOpenError);
    expect(called).toBe(false);
  });
  it('a success resets the failure count', async () => {
    const { b } = make();
    await expect(b.run(fail)).rejects.toThrow();
    await expect(b.run(fail)).rejects.toThrow();
    await b.run(async () => 'ok');
    await expect(b.run(fail)).rejects.toThrow();
    await expect(b.run(fail)).rejects.toThrow();
    expect(b.state).toBe('closed');
  });
  it('after the cooldown allows ONE trial: success closes, failure reopens', async () => {
    const { b, advance } = make();
    for (let i = 0; i < 3; i++) await expect(b.run(fail)).rejects.toThrow();
    advance(10_000);
    expect(b.state).toBe('half-open');
    await expect(b.run(fail)).rejects.toBeInstanceOf(AiHttpError);
    expect(b.state).toBe('open');
    advance(10_000);
    await expect(b.run(async () => 'ok')).resolves.toBe('ok');
    expect(b.state).toBe('closed');
  });
  it('half-open admits a single trial at a time', async () => {
    const { b, advance } = make();
    for (let i = 0; i < 3; i++) await expect(b.run(fail)).rejects.toThrow();
    advance(10_000);
    let release!: () => void;
    const trial = b.run(() => new Promise<string>((r) => { release = () => r('ok'); }));
    await expect(b.run(async () => 'second')).rejects.toBeInstanceOf(AiCircuitOpenError);
    release();
    await trial;
  });
  it('non-recoverable failures (bad key, invalid output) do not count against service health', async () => {
    const { b } = make();
    for (let i = 0; i < 10; i++) await expect(b.run(() => Promise.reject(new AiHttpError(401, 'key')))).rejects.toThrow();
    expect(b.state).toBe('closed');
  });
});
