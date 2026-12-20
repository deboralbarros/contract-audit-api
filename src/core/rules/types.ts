import { IsoDate } from '../dates/br-date';
import { LedgerEntry } from '../balance/ledger';
import { Cents } from '../money/money';
import { Invoice, Measurement } from '../normalize/rows';
import { PriceBook } from '../pricing/price-versions';
import { ContractState } from '../timeline/state';
import { ContractInput, TimelineEvent } from '../types';

export const SEVERITIES = [
  'HIGH',
  'MEDIUM',
  'LOW',
] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FINDING_CODES = [
  'PRICE_ABOVE_LPU',
  'NO_LPU_IN_FORCE',
  'BILLED_QTY_EXCEEDS_MEASURED',
  'TOTAL_MISMATCH',
  'EXECUTION_DURING_SUSPENSION',
  'EXECUTION_AFTER_CUTOFF',
  'EXECUTION_OUT_OF_TERM',
  'ORPHAN_INVOICE',
  'INVOICE_BEFORE_BULLETIN',
  'REVERSAL_EXCEEDS_INVOICE',
  'BALANCE_EXCEEDED',
  'EXTENSION_WITHOUT_FUNDS',
  'ADDENDA_ABOVE_LIMIT',
  'SLA_BELOW_TARGET',
  'SLA_CRITICAL',
  'MEASUREMENT_WITHOUT_FIELD_APPROVAL',
] as const;
export type FindingCode = (typeof FINDING_CODES)[number];

export const SUBJECT_TYPES = [
  'CONTRACT',
  'BULLETIN',
  'INVOICE_ENTRY',
  'FISCAL_DOCUMENT',
] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

export interface Finding {
  code: FindingCode;
  severity: Severity;
  ruleId: string;
  subjectType: SubjectType;
  subjectId: string;
  /** Financial exposure in cents, when it can be computed deterministically. */
  impactCents: Cents | null;
  evidence: Record<string, string | number | boolean | null>;
}

/** Stable identity of a finding: one row per (code, subject), which makes ingestion idempotent. */
export const naturalKey = (f: Pick<Finding, 'code' | 'subjectType' | 'subjectId'>): string =>
  `${f.code}|${f.subjectType}|${f.subjectId}`;

export interface CategoryParams {
  slaTargetPct: number;
  /** Percentage points subtracted from the raw SLA before comparing with the target. */
  slaDeflatorPp: number;
  /** Max (addendum 1 + 2) as % of the initial ceiling. */
  addendumLimitPct: number;
  priceToleranceCents: Cents;
}

export const DEFAULT_PARAMS: CategoryParams = {
  slaTargetPct: 98,
  slaDeflatorPp: 0,
  addendumLimitPct: 50,
  priceToleranceCents: 0,
};

export type LinkStatus = 'LINKED' | 'INFERRED' | 'ORPHAN' | 'AMBIGUOUS';

export interface InvoiceLink {
  invoice: Invoice;
  measurement: Measurement | null;
  status: LinkStatus;
}

export interface RuleContext {
  contract: ContractInput;
  events: TimelineEvent[];
  priceBook: PriceBook;
  measurements: Measurement[];
  invoices: Invoice[];
  links: Map<number, InvoiceLink>;
  ledger: LedgerEntry[];
  params: CategoryParams;
  today: IsoDate;
  stateAt(date: IsoDate): ContractState;
}

export interface Rule {
  /** Stable id, e.g. "general.price-above-lpu". A pack overrides or disables a rule by this id. */
  id: string;
  evaluate(ctx: RuleContext): Finding[];
}

export interface CategoryPack {
  category: string;
  params?: Partial<CategoryParams>;
  /** Replace a general rule by id. */
  overrides?: Record<string, Rule>;
  /** Turn off general rules by id. */
  disabled?: string[];
  extraRules?: Rule[];
}
