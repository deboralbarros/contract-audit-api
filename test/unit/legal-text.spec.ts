import { parseLegalText } from '../../src/core/legal-text/parse-legal-text';

describe('parseLegalText', () => {
  it('returns nothing for empty text', () => {
    expect(parseLegalText(null)).toEqual({ events: [], reviews: [] });
    expect(parseLegalText('  ')).toEqual({ events: [], reviews: [] });
  });

  describe('suspension', () => {
    it('parses an explicit period', () => {
      const r = parseLegalText('Contrato suspenso de 10/06/2025 a 20/06/2025 por ordem da contratante.');
      expect(r.reviews).toEqual([]);
      expect(r.events).toEqual([
        expect.objectContaining({ type: 'SUSPENSION', startDate: '2025-06-10', endDate: '2025-06-20' }),
      ]);
    });
    it('pairs a start with a resume date in the next clause', () => {
      const r = parseLegalText('Execução suspensa a partir de 10/06/2025. Retomada em 25/06/2025.');
      expect(r.events).toEqual([expect.objectContaining({ type: 'SUSPENSION', startDate: '2025-06-10', endDate: '2025-06-25' })]);
    });
    it('sends an open-ended suspension to review instead of presuming an end', () => {
      const r = parseLegalText('Execução suspensa a partir de 10/06/2025 sem previsão de retorno.');
      expect(r.events).toEqual([]);
      expect(r.reviews.map((x) => x.code)).toEqual(['INCOMPLETE_SUSPENSION_PERIOD']);
    });
    it('sends an inverted period to review', () => {
      const r = parseLegalText('Suspenso de 20/06/2025 a 10/06/2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews[0].code).toBe('INVERTED_SUSPENSION_PERIOD');
    });
    it('sends long-form dates (not understood) to review', () => {
      const r = parseLegalText('Fica suspensa a execução entre 10 de junho de 2025 e 20 de junho de 2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews[0].code).toBe('UNRECOGNIZED_DATE_TEXT');
    });
    it('rejects an impossible date (31/02) without guessing', () => {
      const r = parseLegalText('Suspenso de 31/02/2025 a 10/03/2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews[0].code).toBe('INVALID_DATE');
      expect(r.reviews[0].rawDates).toContain('31/02/2025');
    });
    it('ignores negated mentions', () => {
      expect(parseLegalText('Não houve suspensão contratual.')).toEqual({ events: [], reviews: [] });
    });
  });

  describe('closure cutoff', () => {
    it('parses an explicit cutoff date', () => {
      const r = parseLegalText('Encerramento antecipado por acordo. Data de corte: 15/08/2025. Serviços executados até a data de corte poderão ser faturados.');
      expect(r.reviews).toEqual([]);
      expect(r.events).toEqual([expect.objectContaining({ type: 'TERMINATION', startDate: '2025-08-15' })]);
    });
    it('does not treat a closure date as a cutoff', () => {
      const r = parseLegalText('Contrato encerrado antecipadamente em 15/08/2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews.map((x) => x.code)).toEqual(['TERMINATION_WITHOUT_CUTOFF']);
    });
    it('does not raise the missing-cutoff review when another clause states it', () => {
      const r = parseLegalText('Rescisão amigável em 20/08/2025. Data de corte em 10/08/2025.');
      expect(r.reviews).toEqual([]);
      expect(r.events[0]).toMatchObject({ type: 'TERMINATION', startDate: '2025-08-10' });
    });
    it('flags conflicting cutoffs and produces no event', () => {
      const r = parseLegalText('Data de corte em 10/08/2025. Data de corte em 12/08/2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews[0].code).toBe('CONFLICTING_CUTOFF');
    });
    it('rejects an invalid cutoff date', () => {
      const r = parseLegalText('Encerramento com data de corte em 31/04/2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews[0].code).toBe('INVALID_DATE');
    });
  });

  describe('addendum effect date', () => {
    it('parses the effect date of a numbered addendum', () => {
      const r = parseLegalText('Aditivo nº 2 com efeitos a partir de 01/03/2025.');
      expect(r.events).toEqual([expect.objectContaining({ type: 'ADDENDUM_EFFECT', addendumIndex: 2, startDate: '2025-03-01' })]);
    });
    it('sends an addendum without index to review', () => {
      const r = parseLegalText('Aditivo com efeitos a partir de 01/03/2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews[0].code).toBe('ADDENDUM_WITHOUT_INDEX');
    });
    it('sends long-form addendum dates to review', () => {
      const r = parseLegalText('Aditivo nº 1 com efeitos financeiros a partir de 1º de março de 2025.');
      expect(r.events).toEqual([]);
      expect(r.reviews[0].code).toBe('UNRECOGNIZED_DATE_TEXT');
    });
    it('ignores a signature date without effect wording', () => {
      expect(parseLegalText('Aditivo nº 1 assinado em 10/02/2025.')).toEqual({ events: [], reviews: [] });
    });
  });

  describe('contract boilerplate', () => {
    it.each([
      'A CONTRATANTE poderá suspender a execução dos serviços, mediante notificação prévia à CONTRATADA.',
      'O presente contrato poderá ser rescindido por qualquer das partes, mediante aviso com 30 dias de antecedência.',
      'Em caso de encerramento antecipado, as partes ajustarão a data de corte em instrumento próprio.',
      'Contrato sem aditivos, suspensões ou encerramento.',
    ])('is not an event and not a review: %s', (clause) => {
      expect(parseLegalText(clause)).toEqual({ events: [], reviews: [] });
    });
    it('a conditional clause that carries a concrete date is still examined', () => {
      const r = parseLegalText('A contratante poderá suspender a execução a partir de 10/06/2025.');
      expect(r.reviews[0].code).toBe('INCOMPLETE_SUSPENSION_PERIOD');
    });
    it('a conditional clause with a long-form date is still a review', () => {
      const r = parseLegalText('Caso necessário, a execução será suspensa a partir de 10 de junho de 2025.');
      expect(r.reviews[0].code).toBe('UNRECOGNIZED_DATE_TEXT');
    });
    it('headings are not statements, but an all-caps clause with dates still is', () => {
      expect(parseLegalText('CLÁUSULA 4ª — DA SUSPENSÃO')).toEqual({ events: [], reviews: [] });
      expect(parseLegalText('SUSPENSO DE 10/05/2025 A 20/05/2025').events).toHaveLength(1);
    });
    it('a term extension is not an addendum effect', () => {
      expect(parseLegalText('TERMO ADITIVO Nº 1 prorroga o prazo de vigência até 31/12/2025, sem acréscimo de valor.')).toEqual({ events: [], reviews: [] });
    });
  });

  it('keeps the quote literally present in the source text', () => {
    const text = 'Cláusula 7. Contrato suspenso de 10/06/2025 a 20/06/2025 por ordem da contratante.';
    const r = parseLegalText(text);
    expect(text.includes(r.events[0].quote)).toBe(true);
  });
});
