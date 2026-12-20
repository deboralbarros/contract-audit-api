import { datesWritten } from '../../src/core/legal-text/long-form-dates';
import { parseLegalText } from '../../src/core/legal-text/parse-legal-text';
import { ProposedEvent, quoteIsLiteral, verifyProposals } from '../../src/core/legal-text/verify-proposal';

describe('datesWritten', () => {
  it('reads long-form and numeric dates in order of appearance', () => {
    expect(datesWritten('de 1º de março de 2025 até 15/04/2025 e 10 de junho de 2025')).toEqual(['2025-03-01', '2025-04-15', '2025-06-10']);
  });
  it('ignores impossible calendar dates and unknown months', () => {
    expect(datesWritten('31 de fevereiro de 2025 e 5 de foobar de 2025 e 31/02/2025')).toEqual([]);
  });
  it('is accent- and case-insensitive on the month', () => {
    expect(datesWritten('2 de MARÇO de 2025')).toEqual(['2025-03-02']);
  });
});

const TEXT = [
  'TERMO ADITIVO Nº 1 AO CONTRATO CT-018',
  'O presente Termo Aditivo produzirá efeitos financeiros a partir de 1º de março de 2025.',
  'Fica suspensa a execução dos serviços entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025.',
].join('\n');

const addendum = (over: Partial<ProposedEvent> = {}): ProposedEvent => ({
  type: 'ADDENDUM_EFFECT', startDate: '2025-03-01', endDate: null, addendumIndex: 1, quote: 'efeitos financeiros a partir de 1º de março de 2025', ...over,
});
const suspension = (over: Partial<ProposedEvent> = {}): ProposedEvent => ({
  type: 'SUSPENSION', startDate: '2025-02-12', endDate: '2025-02-20', addendumIndex: null,
  quote: 'suspensa a execução dos serviços entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025', ...over,
});

describe('quoteIsLiteral', () => {
  it('accepts a verbatim excerpt, tolerating only whitespace differences', () => {
    expect(quoteIsLiteral('efeitos financeiros  a partir\nde 1º de março de 2025', TEXT)).toBe(true);
  });
  it('rejects paraphrases, extra words and case changes', () => {
    expect(quoteIsLiteral('efeitos financeiros a partir de 1 de março de 2025', TEXT)).toBe(false);
    expect(quoteIsLiteral('EFEITOS FINANCEIROS A PARTIR DE 1º DE MARÇO DE 2025', TEXT)).toBe(false);
    expect(quoteIsLiteral('efeitos financeiros a partir de 1º de março de 2025, conforme acordado', TEXT)).toBe(false);
  });
  it('rejects empty or trivially short quotes', () => {
    expect(quoteIsLiteral('', TEXT)).toBe(false);
    expect(quoteIsLiteral('de', TEXT)).toBe(false);
  });
});

describe('verifyProposals: the deterministic gate for AI output', () => {
  it('accepts well-grounded proposals', () => {
    const r = verifyProposals([addendum(), suspension()], TEXT, []);
    expect(r.accepted).toHaveLength(2);
    expect(r.discarded).toEqual([]);
  });
  it('drops a field whose quote is not in the document', () => {
    const r = verifyProposals([addendum({ quote: 'efeitos financeiros a partir de 1º de abril de 2025' })], TEXT, []);
    expect(r.accepted).toEqual([]);
    expect(r.discarded[0].reason).toBe('QUOTE_NOT_IN_TEXT');
  });
  it('drops a real quote paired with a date the quote does not contain', () => {
    const r = verifyProposals([addendum({ startDate: '2025-04-01' })], TEXT, []);
    expect(r.discarded[0].reason).toBe('DATE_NOT_IN_QUOTE');
  });
  it('requires the suspension end date to be in the quote too', () => {
    const r = verifyProposals([suspension({ endDate: '2025-02-28' })], TEXT, []);
    expect(r.discarded[0].reason).toBe('DATE_NOT_IN_QUOTE');
  });
  it('drops impossible dates and incoherent fields', () => {
    expect(verifyProposals([addendum({ startDate: '2025-02-31' })], TEXT, []).discarded[0].reason).toBe('INVALID_DATE');
    expect(verifyProposals([addendum({ addendumIndex: null })], TEXT, []).discarded[0].reason).toBe('INCONSISTENT_FIELDS');
    expect(verifyProposals([suspension({ endDate: null })], TEXT, []).discarded[0].reason).toBe('INCONSISTENT_FIELDS');
    expect(verifyProposals([suspension({ startDate: '2025-02-20', endDate: '2025-02-12' })], TEXT, []).discarded[0].reason).toBe('INCONSISTENT_FIELDS'); // inverted period
  });
  it('the AI never overrides what the parser understood', () => {
    const doc = `${TEXT}\nData de corte: 30/04/2025.`;
    const parsed = parseLegalText(doc).events;
    const termination: ProposedEvent = { type: 'TERMINATION', startDate: '2025-04-30', endDate: null, addendumIndex: null, quote: 'Data de corte: 30/04/2025' };
    expect(verifyProposals([termination], doc, parsed).discarded[0].reason).toBe('ALREADY_UNDERSTOOD_BY_PARSER');
    // even a different cutoff date from the AI is dropped when the parser already read one
    const other: ProposedEvent = { ...termination, startDate: '2025-05-30', quote: 'Data de corte: 30/04/2025' };
    expect(verifyProposals([other], doc, parsed).accepted).toEqual([]);
  });
  it('drops duplicate proposals', () => {
    const r = verifyProposals([addendum(), addendum()], TEXT, []);
    expect(r.accepted).toHaveLength(1);
    expect(r.discarded[0].reason).toBe('DUPLICATE_PROPOSAL');
  });
});
