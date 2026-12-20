import { normalizeContractRow, RawContractRow } from '../../src/core/normalize/contract';
import { parseLegalText } from '../../src/core/legal-text/parse-legal-text';
import { buildTimeline, ApprovedEvent } from '../../src/core/timeline/timeline';
import { resolveStateAt } from '../../src/core/timeline/state';

const row = (over: Partial<RawContractRow> = {}): RawContractRow => ({
  cd_contrato: 'CT-X', cd_categoria: 'TELECOM', cd_regional: 'SUL',
  dt_inicio_orig: '01/01/2025', dt_fim_orig: '31/12/2025', dt_prorrogacao_fim: null,
  vl_teto_inicial: '100000.00', vl_aditivo_1: null, vl_aditivo_2: null, vl_saldo_calculado: '100000.00',
  ds_obs_juridica: null, ...over,
});

function build(over: Partial<RawContractRow> = {}, approved: ApprovedEvent[] = []) {
  const { input, reviews: nr } = normalizeContractRow(row(over));
  const parsed = parseLegalText(input.legalNotes);
  const t = buildTimeline(input, parsed.events.map((e) => ({ ...e, sourceRef: 'ds_obs_juridica' })), approved);
  return { input, events: t.events, reviews: [...nr, ...t.reviews] };
}

describe('contract normalization', () => {
  it('turns invalid dates into reviews and null, never a guess', () => {
    const { input, reviews } = normalizeContractRow(row({ dt_fim_orig: '31/02/2025' }));
    expect(input.originalEndDate).toBeNull();
    expect(reviews[0]).toMatchObject({ code: 'INVALID_DATE', source: 'tb_contratos_mestre.dt_fim_orig' });
  });
  it('flags an extension earlier than the original end', () => {
    const { reviews } = normalizeContractRow(row({ dt_prorrogacao_fim: '01/06/2025' }));
    expect(reviews[0].code).toBe('INCONSISTENT_DATE');
  });
  it('converts money to cents', () => {
    expect(normalizeContractRow(row({ vl_aditivo_1: '1234.50' })).input.addendum1Cents).toBe(123450);
  });
});

describe('state on the execution date', () => {
  it('is IN_FORCE inside the term and FORA before start / after end', () => {
    const { input, events } = build();
    expect(resolveStateAt(input, events, '2025-06-01').status).toBe('IN_FORCE');
    expect(resolveStateAt(input, events, '2024-12-31').status).toBe('OUT_OF_TERM');
    expect(resolveStateAt(input, events, '2026-01-01').status).toBe('OUT_OF_TERM');
    expect(resolveStateAt(input, events, '2025-12-31').status).toBe('IN_FORCE'); // end inclusive
  });
  it('extension moves the term end without adding funds', () => {
    const { input, events } = build({ dt_prorrogacao_fim: '30/06/2026' });
    const s = resolveStateAt(input, events, '2026-03-10');
    expect(s.status).toBe('IN_FORCE');
    expect(s.inExtension).toBe(true);
    expect(s.ceilingCents).toBe(10000000);
    expect(resolveStateAt(input, events, '2026-07-01').status).toBe('OUT_OF_TERM');
  });
  it('suspension is inclusive on both ends and read from free text', () => {
    const { input, events } = build({ ds_obs_juridica: 'Contrato suspenso de 10/06/2025 a 20/06/2025.' });
    expect(resolveStateAt(input, events, '2025-06-09').status).toBe('IN_FORCE');
    expect(resolveStateAt(input, events, '2025-06-10').status).toBe('SUSPENDED');
    expect(resolveStateAt(input, events, '2025-06-20').status).toBe('SUSPENDED');
    expect(resolveStateAt(input, events, '2025-06-21').status).toBe('IN_FORCE');
  });
  it('closure: service executed up to the cutoff is valid, after it is TERMINATED', () => {
    const { input, events } = build({ ds_obs_juridica: 'Encerramento antecipado. Data de corte: 15/08/2025.' });
    expect(resolveStateAt(input, events, '2025-08-15').status).toBe('IN_FORCE');
    expect(resolveStateAt(input, events, '2025-08-16').status).toBe('TERMINATED');
    expect(resolveStateAt(input, events, '2025-08-16').closureCutoff).toBe('2025-08-15');
  });
  it('is TERM_UNDEFINED when the start date is unusable', () => {
    const { input, events } = build({ dt_inicio_orig: '31/02/2025' });
    expect(resolveStateAt(input, events, '2025-06-01').status).toBe('TERM_UNDEFINED');
  });
});

describe('addenda', () => {
  it('without an effect date: valid since the start AND sent to human review', () => {
    const { input, events, reviews } = build({ vl_aditivo_1: '20000.00' });
    const ev = events.find((e) => e.type === 'VALUE_ADDENDUM')!;
    expect(ev).toMatchObject({ effectiveDate: '2025-01-01', needsReview: true, origin: 'STRUCTURED_SOURCE' });
    expect(reviews.map((r) => r.code)).toContain('ADDENDUM_WITHOUT_EFFECT_DATE');
    const s = resolveStateAt(input, events, '2025-01-01');
    expect(s.ceilingCents).toBe(12000000);
    expect(s.hasUnconfirmedAddendum).toBe(true);
  });
  it('uses the effect date found by the parser', () => {
    const { input, events, reviews } = build({ vl_aditivo_1: '20000.00', ds_obs_juridica: 'Aditivo nº 1 com efeitos a partir de 01/07/2025.' });
    expect(reviews).toEqual([]);
    expect(resolveStateAt(input, events, '2025-06-30').ceilingCents).toBe(10000000);
    expect(resolveStateAt(input, events, '2025-07-01').ceilingCents).toBe(12000000);
  });
  it('an approved AI event resolves a long-form date and clears the review', () => {
    const approved: ApprovedEvent[] = [{ type: 'ADDENDUM_EFFECT', addendumIndex: 1, startDate: '2025-03-01', endDate: null, quote: '1º de março de 2025', sourceRef: 'ged:7' }];
    const { input, events, reviews } = build({ vl_aditivo_1: '20000.00' }, approved);
    const ev = events.find((e) => e.type === 'VALUE_ADDENDUM')!;
    expect(ev).toMatchObject({ effectiveDate: '2025-03-01', origin: 'AI_APPROVED', needsReview: false });
    expect(reviews.map((r) => r.code)).not.toContain('ADDENDUM_WITHOUT_EFFECT_DATE');
    expect(resolveStateAt(input, events, '2025-02-28').ceilingCents).toBe(10000000);
  });
  it('parser wins over a diverging approved AI date', () => {
    const approved: ApprovedEvent[] = [{ type: 'ADDENDUM_EFFECT', addendumIndex: 1, startDate: '2025-09-01', endDate: null, quote: 'q', sourceRef: 'ged:7' }];
    const { events } = build({ vl_aditivo_1: '20000.00', ds_obs_juridica: 'Aditivo nº 1 com efeitos a partir de 01/07/2025.' }, approved);
    expect(events.find((e) => e.type === 'VALUE_ADDENDUM')).toMatchObject({ effectiveDate: '2025-07-01', origin: 'PARSED_TEXT' });
  });
  it('AI never overrides a parsed cutoff', () => {
    const approved: ApprovedEvent[] = [{ type: 'TERMINATION', addendumIndex: null, startDate: '2025-09-30', endDate: null, quote: 'q', sourceRef: 'ged:8' }];
    const { input, events, reviews } = build({ ds_obs_juridica: 'Data de corte: 15/08/2025.' }, approved);
    expect(events.filter((e) => e.type === 'TERMINATION')).toHaveLength(1);
    expect(reviews.map((r) => r.code)).toContain('AI_DIVERGES_FROM_PARSER');
    expect(resolveStateAt(input, events, '2025-08-20').status).toBe('TERMINATED');
  });
  it('an approved suspension from AI applies to state', () => {
    const approved: ApprovedEvent[] = [{ type: 'SUSPENSION', addendumIndex: null, startDate: '2025-06-10', endDate: '2025-06-20', quote: 'q', sourceRef: 'ged:9' }];
    const { input, events } = build({}, approved);
    expect(resolveStateAt(input, events, '2025-06-15').status).toBe('SUSPENDED');
    expect(events.find((e) => e.type === 'SUSPENSION')!.origin).toBe('AI_APPROVED');
  });
});
