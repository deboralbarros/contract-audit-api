import { readFileSync } from 'fs';
import { join } from 'path';
import { auditContract } from '../../src/core/audit/audit-contract';
import { ApprovedEvent } from '../../src/core/timeline/timeline';
import { RuleEngine } from '../../src/core/rules/engine';
import { defaultRegistry } from '../../src/core/rules/registry';
import { SEED, seedBundles } from '../../seed/data';
import { renderSeedSql } from '../../seed/render';
import { EDGE_CASES, SOURCE_TRAPS } from '../../seed/types';
import { TODAY } from '../fixtures/builders';

const engine = new RuleEngine(defaultRegistry());
const run = (code: string, approved: ApprovedEvent[] = []) => {
  const s = SEED.find((x) => x.bundle.contract.cd_contrato === code)!;
  return auditContract({ ...s.bundle, approvedEvents: approved }, engine, TODAY);
};
const sorted = (a: string[]) => [...a].sort();

describe('seed: shape', () => {
  it('has the 18 contracts, CT-001..CT-018', () => {
    expect(SEED.map((s) => s.bundle.contract.cd_contrato)).toEqual(Array.from({ length: 18 }, (_, i) => `CT-${String(i + 1).padStart(3, '0')}`));
  });
  it('uses at least two categories with a pack and one without', () => {
    const cats = new Set(SEED.map((s) => s.bundle.contract.cd_categoria));
    const withPack = [...cats].filter((c) => defaultRegistry().resolve(c));
    const without = [...cats].filter((c) => !defaultRegistry().resolve(c));
    expect(withPack.length).toBeGreaterThanOrEqual(2);
    expect(without.length).toBeGreaterThanOrEqual(1);
  });
  it('has globally unique source ids (the source tables have single-column keys)', () => {
    const b = seedBundles();
    const uniq = (xs: number[]) => new Set(xs).size === xs.length;
    expect(uniq(b.flatMap((x) => x.lpu.map((r) => r.id_seq)))).toBe(true);
    expect(uniq(b.flatMap((x) => x.measurements.map((r) => r.id_boletim)))).toBe(true);
    expect(uniq(b.flatMap((x) => x.invoices.map((r) => r.id_lancamento)))).toBe(true);
    expect(uniq(b.flatMap((x) => x.documents.map((r) => r.id)))).toBe(true);
  });
  it('is deterministic', () => {
    expect(renderSeedSql(seedBundles())).toBe(renderSeedSql(seedBundles()));
  });
  it('the SQL committed for database initialization is exactly what the seed renders (no drift)', () => {
    const committed = readFileSync(join(__dirname, '../../docker/db-init/04-seed-src.sql'), 'utf8');
    expect(committed).toBe(renderSeedSql(seedBundles()));
  });
  it('contains no secret-looking strings', () => {
    expect(renderSeedSql(seedBundles())).not.toMatch(/AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,}/);
  });
});

describe('seed: coverage of the approved edge cases and source traps', () => {
  it.each(EDGE_CASES)('edge case "%s" is exercised by at least one contract', (c) => {
    expect(SEED.filter((s) => s.edgeCases.includes(c)).length).toBeGreaterThan(0);
  });
  it.each(SOURCE_TRAPS)('source trap "%s" is exercised by at least one contract', (t) => {
    expect(SEED.filter((s) => s.traps.includes(t)).length).toBeGreaterThan(0);
  });
  it('every contract declares what it is for', () => {
    SEED.forEach((s) => expect(s.edgeCases.length).toBeGreaterThan(0));
  });
});

describe('seed: each contract produces exactly the declared exceptions and reviews', () => {
  it.each(SEED.map((s) => [s.bundle.contract.cd_contrato, s.title, s] as const))('%s — %s', (code, _t, s) => {
    const r = run(code);
    expect({ findings: sorted(r.findings.map((f) => f.code)), reviews: sorted(r.reviews.map((x) => x.code)) }).toEqual({
      findings: sorted(s.expected.findings), reviews: sorted(s.expected.reviews),
    });
  });

  it('CT-001 (clean control) raises zero exceptions and zero reviews', () => {
    const r = run('CT-001');
    expect(r.findings).toEqual([]);
    expect(r.reviews).toEqual([]);
  });

  it('only the AI-demo contract changes after approval, and only because of approved events', () => {
    const approved: ApprovedEvent[] = [
      { type: 'ADDENDUM_EFFECT', addendumIndex: 1, startDate: '2025-03-01', endDate: null, quote: 'efeitos financeiros a partir de 1º de março de 2025', sourceRef: 'ged:1802' },
      { type: 'SUSPENSION', addendumIndex: null, startDate: '2025-02-12', endDate: '2025-02-20', quote: 'entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025', sourceRef: 'ged:1803' },
    ];
    const s = SEED.find((x) => x.expectedAfterApproval)!;
    const r = run('CT-018', approved);
    expect({ findings: sorted(r.findings.map((f) => f.code)), reviews: sorted(r.reviews.map((x) => x.code)) }).toEqual({
      findings: sorted(s.expectedAfterApproval!.findings), reviews: sorted(s.expectedAfterApproval!.reviews),
    });
    const balance = r.findings.find((f) => f.code === 'BALANCE_EXCEEDED')!;
    expect(balance.impactCents).toBe(2100000);
    expect(balance.evidence).toMatchObject({ breakingEntryId: 1801 });
    expect(SEED.filter((x) => x.expectedAfterApproval)).toHaveLength(1);
  });

  it('specific values: price above LPU after a retroactive readjustment, residual and balance numbers', () => {
    const p = run('CT-002').findings[0];
    expect(p.impactCents).toBe(150000); // (1650 - 1500) x 10
    expect(p.evidence).toMatchObject({ lpuCents: 150000, chargedCents: 165000, executionDate: '2025-02-22' });
    expect(run('CT-009').findings[0]).toMatchObject({ code: 'BALANCE_EXCEEDED', impactCents: 1060000 });
    expect(run('CT-006').findings[0]).toMatchObject({ code: 'EXTENSION_WITHOUT_FUNDS', impactCents: 800000 });
    expect(run('CT-005').findings[0].evidence).toMatchObject({ closureCutoff: '2025-07-31', executionDate: '2025-08-05' });
    expect(run('CT-008').findings[0]).toMatchObject({ subjectId: '4500080101', impactCents: 630000 });
    expect(run('CT-017').findings[0].impactCents).toBe(15 * 54000);
  });

  it('CT-007: the reversal stored as a positive value is applied as negative (net fits the ceiling)', () => {
    const r = run('CT-007');
    expect(r.ledger.map((e) => e.signedCents)).toEqual([5400000, -2160000, 5400000]);
    expect(r.ledger[2].balanceCents).toBe(10000000 - 8640000);
  });

  it('CT-004: valid residual is billable; CT-014: nothing ambiguous becomes an event', () => {
    expect(run('CT-004').events.some((e) => e.type === 'TERMINATION')).toBe(true);
    expect(run('CT-014').events.some((e) => e.type === 'SUSPENSION' || e.type === 'TERMINATION')).toBe(false);
  });

  it('CT-003: the same suspension in the notes and in a GED order is a single event', () => {
    expect(run('CT-003').events.filter((e) => e.type === 'SUSPENSION')).toHaveLength(1);
  });
});
