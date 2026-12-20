import { Cents } from './money/money';
import { IsoDate } from './dates/br-date';

export const EVENT_TYPES = [
  'START',
  'ORIGINAL_END',
  'EXTENSION',
  'VALUE_ADDENDUM',
  'SUSPENSION',
  'TERMINATION',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_ORIGINS = [
  'STRUCTURED_SOURCE',
  'PARSED_TEXT',
  'AI_APPROVED',
  'HUMAN',
] as const;
export type EventOrigin = (typeof EVENT_ORIGINS)[number];

/** Reasons a piece of data goes to manual review instead of being presumed. */
export const REVIEW_CODES = [
  'INVALID_DATE',
  'INCONSISTENT_DATE',
  'MISSING_DATE',
  'FUTURE_DATE',
  'AMBIGUOUS_INVOICE_LINK',
  'UNRECOGNIZED_DATE_TEXT',
  'INCOMPLETE_SUSPENSION_PERIOD',
  'INVERTED_SUSPENSION_PERIOD',
  'TERMINATION_WITHOUT_CUTOFF',
  'CONFLICTING_CUTOFF',
  'ADDENDUM_WITHOUT_INDEX',
  'CONFLICTING_ADDENDUM_DATE',
  'ADDENDUM_WITHOUT_EFFECT_DATE',
  'AI_DIVERGES_FROM_PARSER',
  'OPENING_BALANCE_MISMATCH',
  'OVERLAPPING_LPU',
  'LPU_WITHOUT_START',
] as const;
export type ReviewCode = (typeof REVIEW_CODES)[number];

export interface ReviewItem {
  code: ReviewCode;
  /** Where it came from, e.g. "tb_contratos_mestre.dt_fim_orig" or "ged:12". */
  source: string;
  excerpt: string;
  rawDates?: string[];
}

export interface ContractInput {
  code: string;
  category: string;
  regional: string;
  startDate: IsoDate | null;
  originalEndDate: IsoDate | null;
  extensionEndDate: IsoDate | null;
  ceilingCents: Cents;
  addendum1Cents: Cents | null;
  addendum2Cents: Cents | null;
  declaredInitialBalanceCents: Cents | null;
  legalNotes: string | null;
}

export interface TimelineEvent {
  type: EventType;
  effectiveDate: IsoDate;
  /** Only for SUSPENSION (inclusive end) and EXTENSION (new term end). */
  endDate: IsoDate | null;
  amountCents: Cents | null;
  addendumIndex: 1 | 2 | null;
  origin: EventOrigin;
  sourceRef: string;
  quote: string | null;
  needsReview: boolean;
}
