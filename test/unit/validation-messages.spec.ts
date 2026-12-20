import { z } from 'zod';
import { validationDetails, ValidationIssue } from '../../src/i18n/messages.pt-BR';

/** Words that zod's default messages are made of. If any survives in `problema`, a translation is missing. */
export const ENGLISH = /\b(expected|received|invalid|input|required|string|number|undefined|null|too|small|big|must|match|pattern|unrecognized|key|keys|option|options|characters|least|most|have|be|the|is|are|not|field|value|object|array|boolean|integer|int|to|of|at|than|greater|less|equal|format)\b/i;
export const stripCodes = (s: string) => s.replace(/\b[A-Z][A-Z_]+\b/g, ''); // enum values such as PENDING_REVIEW are codes, not prose

const schema = z.object({
  name: z.string().min(1),
  reason: z.string().min(3).max(10),
  version: z.number().int().min(0).max(5),
  decision: z.enum(['CONFIRM', 'DISMISS']),
  code: z.string().regex(/^[A-Z]+$/),
  flag: z.boolean().optional(),
  tags: z.array(z.string()).min(1).optional(),
}).strict();
const run = (input: unknown) => {
  const r = schema.safeParse(input, { reportInput: true });
  if (r.success) throw new Error('expected a validation failure');
  return validationDetails(r.error.issues as ValidationIssue[]);
};
const ok = { name: 'n', reason: 'abcd', version: 1, decision: 'CONFIRM', code: 'AB' };
const problemOf = (input: unknown, campo: string) => run(input).find((d) => d.campo === campo)?.problema;

describe('validation problems are in pt-BR, by kind of error', () => {
  const cases: [string, unknown, string, string][] = [
    ['missing field', { ...ok, name: undefined }, 'name', 'campo obrigatório'],
    ['wrong type (text)', { ...ok, name: 5 }, 'name', 'deve ser um texto'],
    ['wrong type (number)', { ...ok, version: 'x' }, 'version', 'deve ser um número'],
    ['non-integer number', { ...ok, version: 1.5 }, 'version', 'deve ser um número inteiro'],
    ['wrong type (boolean)', { ...ok, flag: 'sim' }, 'flag', 'deve ser verdadeiro ou falso'],
    ['wrong type (list)', { ...ok, tags: 'a' }, 'tags', 'deve ser uma lista'],
    ['empty string', { ...ok, name: '' }, 'name', 'não pode ser vazio'],
    ['short string', { ...ok, reason: 'ab' }, 'reason', 'muito curto: use pelo menos 3 caracteres'],
    ['long string', { ...ok, reason: 'x'.repeat(11) }, 'reason', 'muito longo: use no máximo 10 caracteres'],
    ['number below range', { ...ok, version: -1 }, 'version', 'deve ser maior ou igual a 0'],
    ['number above range', { ...ok, version: 6 }, 'version', 'deve ser menor ou igual a 5'],
    ['too few items', { ...ok, tags: [] }, 'tags', 'use pelo menos 1 itens'],
    ['invalid enum', { ...ok, decision: 'MAYBE' }, 'decision', 'valor inválido: use um de CONFIRM, DISMISS'],
    ['missing enum', { ...ok, decision: undefined }, 'decision', 'campo obrigatório'],
    ['invalid format', { ...ok, code: 'ab1' }, 'code', 'formato inválido'],
    ['unknown field', { ...ok, extra: 1 }, 'extra', 'campo desconhecido'],
  ];
  it.each(cases)('%s', (_name, input, campo, expected) => {
    expect(problemOf(input, campo)).toBe(expected);
  });

  it('the body itself not being an object is explained', () => {
    expect(run(null)).toEqual([{ campo: '(corpo)', problema: 'o corpo da requisição deve ser um objeto JSON' }]);
    expect(run('texto')[0].problema).toContain('objeto JSON');
  });

  it('every problem of one request is reported, not just the first', () => {
    const d = run({ name: '', reason: 'ab', version: -1, decision: 'X', code: '1', extra: true });
    expect(d.map((x) => x.campo).sort()).toEqual(['code', 'decision', 'extra', 'name', 'reason', 'version']);
  });

  it('no problem text contains English words, for any of the cases above', () => {
    const all = [...cases.map(([, input]) => run(input)).flat(), ...run(null), ...run({})];
    expect(all.length).toBeGreaterThan(20);
    for (const d of all) expect([d.campo, stripCodes(d.problema).match(ENGLISH)]).toEqual([d.campo, null]);
  });

  it('the English detector itself catches zod defaults (so the test above can fail)', () => {
    for (const msg of ['Invalid input: expected string, received undefined', 'Too small: expected string to have >=3 characters', 'Unrecognized key: "x"', 'Invalid option: expected one of "A"|"B"']) {
      expect(msg.match(ENGLISH)).not.toBeNull();
    }
  });
});
