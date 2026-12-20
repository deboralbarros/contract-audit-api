import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { GENERAL_RULES } from '../../src/core/rules/general';
import { CONTRACT_STATUSES } from '../../src/core/timeline/state';
import { EVENT_ORIGINS, EVENT_TYPES, REVIEW_CODES } from '../../src/core/types';
import { FINDING_CODES, SEVERITIES, SUBJECT_TYPES } from '../../src/core/rules/types';
import {
  ERROR_CODES, ERROR_MESSAGES, EVENT_TYPE_LABELS, FINDING_LABELS, ORIGIN_LABELS, REVIEW_LABELS, SEVERITY_LABELS, STATUS_LABELS, SUBJECT_LABELS,
} from '../../src/i18n/messages.pt-BR';

const cases: [string, readonly string[], Record<string, string>][] = [
  ['finding codes', FINDING_CODES, FINDING_LABELS],
  ['review codes', REVIEW_CODES, REVIEW_LABELS],
  ['contract statuses', CONTRACT_STATUSES, STATUS_LABELS],
  ['event types', EVENT_TYPES, EVENT_TYPE_LABELS],
  ['event origins', EVENT_ORIGINS, ORIGIN_LABELS],
  ['severities', SEVERITIES, SEVERITY_LABELS],
  ['subject types', SUBJECT_TYPES, SUBJECT_LABELS],
  ['API error codes', ERROR_CODES, ERROR_MESSAGES],
];

describe('pt-BR label parity', () => {
  it.each(cases)('every %s has a non-empty label, and there are no orphan labels', (_n, codes, labels) => {
    const missing = codes.filter((c) => !labels[c] || labels[c].trim() === '');
    const extra = Object.keys(labels).filter((k) => !codes.includes(k));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it('every code is an English UPPER_SNAKE identifier', () => {
    for (const [, codes] of cases) for (const c of codes) expect(c).toMatch(/^[A-Z]+(_[A-Z]+)*$/);
  });

  it('every finding code is actually emitted by some rule source (no dead codes)', () => {
    const dir = join(__dirname, '../../src/core/rules');
    const files = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));
    const src = files(dir).filter((f) => !f.endsWith('types.ts')).map((f) => readFileSync(f, 'utf8')).join('\n');
    const dead = FINDING_CODES.filter((c) => !src.includes(`'${c}'`));
    expect(dead).toEqual([]);
  });

  it('every API error code is actually raised somewhere (no dead codes)', () => {
    const dir = join(__dirname, '../../src');
    const files = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));
    const src = files(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('messages.pt-BR.ts') && !f.includes('/generated/')).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(ERROR_CODES.filter((c) => !src.includes(`'${c}'`))).toEqual([]);
  });

  it('rule ids are English, namespaced and unique', () => {
    const ids = GENERAL_RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id) => expect(id).toMatch(/^general\.[a-z]+(-[a-z]+)*$/));
  });
});
