import { IsoDate, parseBrDate } from '../dates/br-date';
import { ReviewCode } from '../types';

export interface ParsedLegalEvent {
  type: 'SUSPENSION' | 'TERMINATION' | 'ADDENDUM_EFFECT';
  /** Suspension start, closure cutoff date, or addendum effective date. */
  startDate: IsoDate;
  /** Inclusive suspension end; null otherwise. */
  endDate: IsoDate | null;
  addendumIndex: 1 | 2 | null;
  /** Literal clause the event came from. */
  quote: string;
}

export interface LegalReview {
  code: ReviewCode;
  excerpt: string;
  rawDates: string[];
}

export interface LegalParseResult {
  events: ParsedLegalEvent[];
  reviews: LegalReview[];
}

const DATE_RE = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g;
const CORTE_DATE_RE = /corte[^0-9]{0,40}(\d{1,2}\/\d{1,2}\/\d{2,4})/;
/** Wording of a general/conditional clause ("poderá suspender", "em caso de rescisão"): boilerplate, not a fact. */
const CONDITIONAL_RE = /\b(podera|poderao|poder-se-a|caso|hipotese|em caso|se houver|quando|mediante|facultad[oa]|sera permitid[oa]|admite-se)\b/;
const LONG_FORM_DATE_RE = /\d{1,2}\s*[ºo°]?\s+de\s+[a-zç]+\s+de\s+\d{4}/;
const ADITIVO_IDX_RE = /aditivo\s*(?:n[.ºo°]*\s*)?(\d+)/;

/** Lowercase without diacritics; keeps string length so offsets map back to the original. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function splitClauses(text: string): string[] {
  return text
    .split(/[;\n]+|\.\s+(?=[A-ZÀ-Ý])/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
}

function datesIn(s: string): { raw: string[]; valid: IsoDate[]; hasInvalid: boolean } {
  const raw = s.match(DATE_RE) ?? [];
  const parsed = raw.map((r) => parseBrDate(r));
  return {
    raw,
    valid: parsed.filter((p): p is IsoDate => p !== null),
    hasInvalid: parsed.some((p) => p === null),
  };
}

/**
 * Deterministic parser of free-text legal notes. Understands only explicit DD/MM/YYYY forms.
 * Anything else that mentions suspension, closure or addendum effects goes to review: never presumed.
 */
export function parseLegalText(text: string | null | undefined): LegalParseResult {
  const result: LegalParseResult = { events: [], reviews: [] };
  if (!text || !text.trim()) return result;

  const clauses = splitClauses(text);
  const closureReviews: LegalReview[] = [];
  const cutoffs: { date: IsoDate; quote: string }[] = [];

  for (let i = 0; i < clauses.length; i++) {
    const clause = clauses[i];
    const f = fold(clause);
    const d = datesIn(clause);
    const review = (code: ReviewCode) => result.reviews.push({ code, excerpt: clause, rawDates: d.raw });

    const negated = /\b(nao|sem)\b[^.;]{0,25}(suspens|suspend|encerr|rescis)/.test(f);
    if (negated) continue;

    // An all-caps clause with no date is a heading (e.g. "CLÁUSULA 4ª — DA SUSPENSÃO"), not a statement.
    if (d.raw.length === 0 && clause === clause.toUpperCase()) continue;

    // General clauses with no concrete date are contract boilerplate: not an event, not worth a review.
    if (CONDITIONAL_RE.test(f) && d.raw.length === 0 && !LONG_FORM_DATE_RE.test(f)) continue;

    const hasSusp = /suspens|suspend|paralis/.test(f);
    const hasClosure = /encerr|rescis|rescind|distrat/.test(f);
    const hasCorte = /\bcorte\b/.test(f);
    const hasAditivo = /aditivo/.test(f);

    if (hasSusp) {
      if (d.hasInvalid) { review('INVALID_DATE'); continue; }
      let valid = d.valid;
      let quote = clause;
      if (valid.length === 1 && i + 1 < clauses.length && /retom|reinicio|volta/.test(fold(clauses[i + 1]))) {
        const next = datesIn(clauses[i + 1]);
        if (next.hasInvalid) { result.reviews.push({ code: 'INVALID_DATE', excerpt: clauses[i + 1], rawDates: next.raw }); continue; }
        if (next.valid.length === 1) { valid = [valid[0], next.valid[0]]; quote = `${clause}. ${clauses[i + 1]}`; i++; }
      }
      if (valid.length === 0) review('UNRECOGNIZED_DATE_TEXT');
      else if (valid.length === 1 || valid.length > 2) review('INCOMPLETE_SUSPENSION_PERIOD');
      else if (valid[1] < valid[0]) review('INVERTED_SUSPENSION_PERIOD');
      else result.events.push({ type: 'SUSPENSION', startDate: valid[0], endDate: valid[1], addendumIndex: null, quote });
      continue;
    }

    if (hasClosure || hasCorte) {
      const m = CORTE_DATE_RE.exec(f);
      if (m) {
        const iso = parseBrDate(m[1]);
        if (iso === null) review('INVALID_DATE');
        else cutoffs.push({ date: iso, quote: clause });
      } else if (hasClosure) {
        closureReviews.push({ code: 'TERMINATION_WITHOUT_CUTOFF', excerpt: clause, rawDates: d.raw });
      }
      continue;
    }

    if (hasAditivo && /a partir de|efeitos?|vigor/.test(f)) {
      const idxM = ADITIVO_IDX_RE.exec(f);
      if (d.hasInvalid) { review('INVALID_DATE'); continue; }
      if (d.valid.length === 0) { review('UNRECOGNIZED_DATE_TEXT'); continue; }
      if (!idxM || (idxM[1] !== '1' && idxM[1] !== '2') || d.valid.length !== 1) { review('ADDENDUM_WITHOUT_INDEX'); continue; }
      result.events.push({
        type: 'ADDENDUM_EFFECT',
        startDate: d.valid[0],
        endDate: null,
        addendumIndex: idxM[1] === '1' ? 1 : 2,
        quote: clause,
      });
      continue;
    }
  }

  const distinct = [...new Set(cutoffs.map((c) => c.date))];
  if (distinct.length === 1) {
    result.events.push({ type: 'TERMINATION', startDate: distinct[0], endDate: null, addendumIndex: null, quote: cutoffs[0].quote });
  } else if (distinct.length > 1) {
    result.reviews.push({ code: 'CONFLICTING_CUTOFF', excerpt: cutoffs.map((c) => c.quote).join(' | '), rawDates: [] });
  } else {
    result.reviews.push(...closureReviews);
  }
  return result;
}
