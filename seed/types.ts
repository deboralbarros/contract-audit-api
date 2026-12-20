import { ContractBundle } from '../src/core/audit/audit-contract';

/** Every edge case and source trap the seed must exercise (the approved list). */
export const EDGE_CASES = [
  'clean-control',
  'retroactive-readjustment',
  'suspension-free-text',
  'termination-valid-residual',
  'termination-invalid-residual',
  'extension-without-funds',
  'reversal-partial',
  'reversal-exceeds-invoice',
  'balance-exceeded',
  'invoice-before-bulletin',
  'orphan-invoice',
  'addenda-above-limit',
  'sla-below-target',
  'ambiguous-text',
  'invalid-date',
  'price-above-lpu',
  'billed-qty-exceeds-measured',
  'ai-resolved-addendum',
  'ai-resolved-suspension',
] as const;
export type EdgeCase = (typeof EDGE_CASES)[number];

/** Source traps that must show up somewhere in the seed. */
export const SOURCE_TRAPS = [
  'text-dates',
  'fixed-addendum-columns',
  'suspension-only-in-free-text',
  'termination-cutoff-only-in-text',
  'lpu-open-ended-end-date',
  'null-bulletin-ref',
  'reversal-stored-positive',
  'multiple-entries-per-doc',
  'raw-sla',
  'initial-balance-only',
] as const;
export type SourceTrap = (typeof SOURCE_TRAPS)[number];

export interface ExpectedAudit {
  findings: string[];
  reviews: string[];
}

export interface SeedContract {
  bundle: ContractBundle;
  title: string;
  edgeCases: EdgeCase[];
  traps: SourceTrap[];
  /** Exact set of finding and review codes the audit must produce on the source as seeded. */
  expected: ExpectedAudit;
  /** Same, once a manager approves every AI proposal for this contract (only for AI-demo contracts). */
  expectedAfterApproval?: ExpectedAudit;
}
