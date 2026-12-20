import { IsoDate, isValidIsoDate } from '../dates/br-date';
import { datesWritten } from './long-form-dates';
import { ParsedLegalEvent } from './parse-legal-text';

export type ProposedType = 'ADDENDUM_EFFECT' | 'SUSPENSION' | 'TERMINATION';

/** An event proposed by AI, already shape-validated. Nothing here is trusted yet. */
export interface ProposedEvent {
  type: ProposedType;
  startDate: IsoDate;
  endDate: IsoDate | null;
  addendumIndex: 1 | 2 | null;
  /** Literal excerpt of the document that supports the event. */
  quote: string;
}

export type DiscardReason =
  | 'QUOTE_NOT_IN_TEXT'
  | 'DATE_NOT_IN_QUOTE'
  | 'INVALID_DATE'
  | 'INCONSISTENT_FIELDS'
  | 'ALREADY_UNDERSTOOD_BY_PARSER'
  | 'DUPLICATE_PROPOSAL';

export interface Discarded {
  event: unknown;
  reason: DiscardReason;
}

/** Whitespace-insensitive (and NFC) literal containment: the quote must be in the document, nothing paraphrased. */
const squash = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
export const quoteIsLiteral = (quote: string, text: string): boolean => {
  const q = squash(quote);
  return q.length >= 8 && squash(text).includes(q);
};

const sameEvent = (a: ProposedEvent, b: ParsedLegalEvent): boolean =>
  a.type === b.type && a.startDate === b.startDate && a.endDate === b.endDate && a.addendumIndex === b.addendumIndex;

/**
 * Deterministic gate for AI proposals. A field survives only if:
 *  - its quote appears literally in the document;
 *  - every date it states is actually written in that quote;
 *  - its fields are coherent for its type;
 *  - the deterministic parser had not already understood it (the AI never overrides the parser).
 * Everything else is discarded and recorded with the reason.
 */
export function verifyProposals(
  proposals: ProposedEvent[],
  documentText: string,
  parsedByParser: ParsedLegalEvent[],
): { accepted: ProposedEvent[]; discarded: Discarded[] } {
  const accepted: ProposedEvent[] = [];
  const discarded: Discarded[] = [];
  const drop = (event: unknown, reason: DiscardReason) => discarded.push({ event, reason });

  for (const p of proposals) {
    if (!isValidIsoDate(p.startDate) || (p.endDate !== null && !isValidIsoDate(p.endDate))) { drop(p, 'INVALID_DATE'); continue; }
    if (!quoteIsLiteral(p.quote, documentText)) { drop(p, 'QUOTE_NOT_IN_TEXT'); continue; }
    const written = datesWritten(p.quote);
    if (!written.includes(p.startDate) || (p.endDate !== null && !written.includes(p.endDate))) { drop(p, 'DATE_NOT_IN_QUOTE'); continue; }
    const coherent =
      (p.type === 'SUSPENSION' && p.endDate !== null && p.endDate >= p.startDate && p.addendumIndex === null) ||
      (p.type === 'TERMINATION' && p.endDate === null && p.addendumIndex === null) ||
      (p.type === 'ADDENDUM_EFFECT' && p.endDate === null && p.addendumIndex !== null);
    if (!coherent) { drop(p, 'INCONSISTENT_FIELDS'); continue; }
    if (parsedByParser.some((e) => sameEvent(p, e) || (e.type === p.type && e.type !== 'SUSPENSION' && (e.addendumIndex ?? 0) === (p.addendumIndex ?? 0)))) {
      drop(p, 'ALREADY_UNDERSTOOD_BY_PARSER');
      continue;
    }
    if (accepted.some((a) => a.type === p.type && a.startDate === p.startDate && a.endDate === p.endDate && a.addendumIndex === p.addendumIndex)) {
      drop(p, 'DUPLICATE_PROPOSAL');
      continue;
    }
    accepted.push(p);
  }
  return { accepted, discarded };
}
