import { IsoDate } from '../dates/br-date';
import { ContractInput, EventOrigin, ReviewItem, TimelineEvent } from '../types';
import { ParsedLegalEvent } from '../legal-text/parse-legal-text';

/** A legal event proposed by AI and approved by a manager. */
export interface ApprovedEvent {
  type: 'SUSPENSION' | 'TERMINATION' | 'ADDENDUM_EFFECT';
  startDate: IsoDate;
  endDate: IsoDate | null;
  addendumIndex: 1 | 2 | null;
  quote: string;
  sourceRef: string;
}

export interface SourcedParsedEvent extends ParsedLegalEvent {
  sourceRef: string;
}

const ORDER: Record<string, number> = {
  START: 0, VALUE_ADDENDUM: 1, SUSPENSION: 2, ORIGINAL_END: 3, EXTENSION: 4, TERMINATION: 5,
};

/** Fallback effective date for an addendum with no stated effect date: valid since the start. */
const BEGINNING_OF_TIME: IsoDate = '1900-01-01';

/**
 * Builds the contract timeline from structured columns, deterministic text parsing and
 * human-approved AI events. Precedence on conflict: structured > parsed text > approved AI.
 */
export function buildTimeline(
  contract: ContractInput,
  parsed: SourcedParsedEvent[],
  approved: ApprovedEvent[],
): { events: TimelineEvent[]; reviews: ReviewItem[] } {
  const events: TimelineEvent[] = [];
  const reviews: ReviewItem[] = [];
  const src = `tb_contratos_mestre:${contract.code}`;

  const push = (e: Partial<TimelineEvent> & Pick<TimelineEvent, 'type' | 'effectiveDate'>) =>
    events.push({
      endDate: null, amountCents: null, addendumIndex: null, origin: 'STRUCTURED_SOURCE',
      sourceRef: src, quote: null, needsReview: false, ...e,
    });

  if (contract.startDate) push({ type: 'START', effectiveDate: contract.startDate });
  if (contract.originalEndDate) push({ type: 'ORIGINAL_END', effectiveDate: contract.originalEndDate });
  if (contract.extensionEndDate) {
    // Extension carries no money: it only moves the term end.
    push({ type: 'EXTENSION', effectiveDate: contract.extensionEndDate, endDate: contract.extensionEndDate });
  }

  // Addendum effect dates: parsed text wins over approved AI; conflicting dates are not presumed.
  const effectFor = (idx: 1 | 2): { date: IsoDate; origin: EventOrigin; quote: string; sourceRef: string } | null => {
    for (const [list, origin] of [[parsed, 'PARSED_TEXT'], [approved, 'AI_APPROVED']] as const) {
      const cands = (list as (ParsedLegalEvent | ApprovedEvent)[]).filter((e) => e.type === 'ADDENDUM_EFFECT' && e.addendumIndex === idx);
      const dates = [...new Set(cands.map((c) => c.startDate))];
      if (dates.length > 1) {
        reviews.push({ code: 'CONFLICTING_ADDENDUM_DATE', source: src, excerpt: `aditivo ${idx}: ${dates.join(' / ')}`, rawDates: dates });
        return null;
      }
      if (dates.length === 1) {
        const c = cands[0] as SourcedParsedEvent | ApprovedEvent;
        return { date: dates[0], origin, quote: c.quote, sourceRef: c.sourceRef };
      }
    }
    return null;
  };

  ([[1, contract.addendum1Cents], [2, contract.addendum2Cents]] as const).forEach(([idx, amount]) => {
    if (amount == null || amount === 0) return;
    const eff = effectFor(idx);
    if (eff) {
      push({ type: 'VALUE_ADDENDUM', effectiveDate: eff.date, amountCents: amount, addendumIndex: idx, origin: eff.origin, sourceRef: eff.sourceRef, quote: eff.quote });
    } else {
      push({ type: 'VALUE_ADDENDUM', effectiveDate: contract.startDate ?? BEGINNING_OF_TIME, amountCents: amount, addendumIndex: idx, needsReview: true });
      reviews.push({ code: 'ADDENDUM_WITHOUT_EFFECT_DATE', source: src, excerpt: `vl_aditivo_${idx}` });
    }
  });

  for (const p of parsed) {
    if (p.type === 'ADDENDUM_EFFECT') continue;
    // The same clause can appear in the contract notes and in a GED document: keep one.
    if (events.some((e) => e.type === p.type && e.effectiveDate === p.startDate && e.endDate === p.endDate)) continue;
    push({
      type: p.type, effectiveDate: p.startDate, endDate: p.endDate, origin: 'PARSED_TEXT',
      sourceRef: p.sourceRef, quote: p.quote,
    });
  }

  // AI never overrides what the parser understood.
  for (const a of approved) {
    if (a.type === 'ADDENDUM_EFFECT') continue;
    const same = events.find((e) => e.type === a.type && e.effectiveDate === a.startDate && e.endDate === a.endDate);
    if (same) continue;
    const sameKind = events.some((e) => e.type === a.type && e.origin !== 'AI_APPROVED');
    if (a.type === 'TERMINATION' && sameKind) {
      reviews.push({ code: 'AI_DIVERGES_FROM_PARSER', source: a.sourceRef, excerpt: a.quote });
      continue;
    }
    push({ type: a.type, effectiveDate: a.startDate, endDate: a.endDate, origin: 'AI_APPROVED', sourceRef: a.sourceRef, quote: a.quote });
  }

  events.sort((x, y) => (x.effectiveDate < y.effectiveDate ? -1 : x.effectiveDate > y.effectiveDate ? 1 : ORDER[x.type] - ORDER[y.type]));
  return { events, reviews };
}
