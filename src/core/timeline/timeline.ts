import { IsoDate } from '../dates/br-date';
import { ContractInput, EventOrigin, ReviewItem, TimelineEvent } from '../types';
import { ParsedLegalEvent } from '../legal-text/parse-legal-text';

/** A legal event proposed by AI and approved by a manager. */
export interface ApprovedEvent {
  type: 'SUSPENSAO' | 'ENCERRAMENTO' | 'EFEITO_ADITIVO';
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
  INICIO: 0, ADITIVO_VALOR: 1, SUSPENSAO: 2, FIM_ORIGINAL: 3, PRORROGACAO: 4, ENCERRAMENTO: 5,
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
      endDate: null, amountCents: null, addendumIndex: null, origin: 'ORIGEM_ESTRUTURADA',
      sourceRef: src, quote: null, needsReview: false, ...e,
    });

  if (contract.startDate) push({ type: 'INICIO', effectiveDate: contract.startDate });
  if (contract.originalEndDate) push({ type: 'FIM_ORIGINAL', effectiveDate: contract.originalEndDate });
  if (contract.extensionEndDate) {
    // Extension carries no money: it only moves the term end.
    push({ type: 'PRORROGACAO', effectiveDate: contract.extensionEndDate, endDate: contract.extensionEndDate });
  }

  // Addendum effect dates: parsed text wins over approved AI; conflicting dates are not presumed.
  const effectFor = (idx: 1 | 2): { date: IsoDate; origin: EventOrigin; quote: string; sourceRef: string } | null => {
    for (const [list, origin] of [[parsed, 'TEXTO_PARSEADO'], [approved, 'IA_APROVADA']] as const) {
      const cands = (list as (ParsedLegalEvent | ApprovedEvent)[]).filter((e) => e.type === 'EFEITO_ADITIVO' && e.addendumIndex === idx);
      const dates = [...new Set(cands.map((c) => c.startDate))];
      if (dates.length > 1) {
        reviews.push({ code: 'ADITIVO_DATA_CONFLITANTE', source: src, excerpt: `aditivo ${idx}: ${dates.join(' / ')}`, rawDates: dates });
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
      push({ type: 'ADITIVO_VALOR', effectiveDate: eff.date, amountCents: amount, addendumIndex: idx, origin: eff.origin, sourceRef: eff.sourceRef, quote: eff.quote });
    } else {
      push({ type: 'ADITIVO_VALOR', effectiveDate: contract.startDate ?? BEGINNING_OF_TIME, amountCents: amount, addendumIndex: idx, needsReview: true });
      reviews.push({ code: 'ADITIVO_SEM_DATA_EFEITO', source: src, excerpt: `vl_aditivo_${idx}` });
    }
  });

  for (const p of parsed) {
    if (p.type === 'EFEITO_ADITIVO') continue;
    // The same clause can appear in the contract notes and in a GED document: keep one.
    if (events.some((e) => e.type === p.type && e.effectiveDate === p.startDate && e.endDate === p.endDate)) continue;
    push({
      type: p.type, effectiveDate: p.startDate, endDate: p.endDate, origin: 'TEXTO_PARSEADO',
      sourceRef: p.sourceRef, quote: p.quote,
    });
  }

  // AI never overrides what the parser understood.
  for (const a of approved) {
    if (a.type === 'EFEITO_ADITIVO') continue;
    const same = events.find((e) => e.type === a.type && e.effectiveDate === a.startDate && e.endDate === a.endDate);
    if (same) continue;
    const sameKind = events.some((e) => e.type === a.type && e.origin !== 'IA_APROVADA');
    if (a.type === 'ENCERRAMENTO' && sameKind) {
      reviews.push({ code: 'IA_DIVERGE_DO_PARSER', source: a.sourceRef, excerpt: a.quote });
      continue;
    }
    push({ type: a.type, effectiveDate: a.startDate, endDate: a.endDate, origin: 'IA_APROVADA', sourceRef: a.sourceRef, quote: a.quote });
  }

  events.sort((x, y) => (x.effectiveDate < y.effectiveDate ? -1 : x.effectiveDate > y.effectiveDate ? 1 : ORDER[x.type] - ORDER[y.type]));
  return { events, reviews };
}
