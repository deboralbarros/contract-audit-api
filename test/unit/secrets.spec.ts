import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import { loadConfig } from '../../src/infra/config/config';

const root = join(__dirname, '../..');
/** Tracked files plus new, not-yet-committed ones that are not ignored: what would be published. */
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean).filter((f) => !/\.(pdf|png|jpg|gif|ico|lock)$/.test(f) && f !== 'package-lock.json' && f !== 'test/unit/secrets.spec.ts'); // this file spells out the patterns

const PATTERNS: [string, RegExp][] = [
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['OpenAI/Anthropic-style key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['GEMINI_API_KEY assigned a real-looking value', /GEMINI_API_KEY=(?!your-gemini-api-key-here\s*$)(?!\s*$)\S{20,}/m],
  ['bearer token', /Bearer\s+eyJ[A-Za-z0-9_-]{20,}\./],
];

describe('no secrets in what would be published', () => {
  it('scans a non-trivial set of files', () => expect(files.length).toBeGreaterThan(30));
  it('.env is ignored and never tracked', () => {
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toMatch(/^\.env$/m);
    expect(files).not.toContain('.env');
  });
  it('.env.example carries only placeholders', () => {
    const ex = readFileSync(join(root, '.env.example'), 'utf8');
    expect(ex).toContain('GEMINI_API_KEY=your-gemini-api-key-here');
    expect(ex).toContain('GEMINI_MODE=mock');
  });
  it.each(PATTERNS)('no %s in any file', (_name, re) => {
    const hits = files.filter((f) => re.test(readFileSync(join(root, f), 'utf8')));
    expect(hits).toEqual([]);
  });
});

describe('configuration', () => {
  const base = { DATABASE_URL: 'postgresql://x', AUDIT_TODAY: '2026-12-19', JWT_SECRET: 'long-enough-secret' };
  it('defaults to the mock and the lite model', () => {
    expect(loadConfig(base)).toMatchObject({ GEMINI_MODE: 'mock', GEMINI_MODEL: 'gemini-3.5-flash-lite' });
  });
  it('real mode requires a key', () => {
    expect(() => loadConfig({ ...base, GEMINI_MODE: 'real' })).toThrow(/GEMINI_API_KEY/);
    expect(loadConfig({ ...base, GEMINI_MODE: 'real', GEMINI_API_KEY: 'k' }).GEMINI_MODE).toBe('real');
  });
  it('"today" must be a plain date and is never taken from the clock', () => {
    expect(() => loadConfig({ ...base, AUDIT_TODAY: '19/12/2026' })).toThrow(/AUDIT_TODAY/);
    expect(() => loadConfig({ DATABASE_URL: 'x', JWT_SECRET: 'long-enough-secret' })).toThrow(/AUDIT_TODAY/);
  });
});
