import { IsoDate } from '../dates/br-date';
import { LedgerEntry } from '../balance/ledger';
import { Cents } from '../money/money';
import { Invoice, Measurement } from '../normalize/rows';
import { PriceBook } from '../pricing/price-versions';
import { ContractState } from '../timeline/state';
import { ContractInput, TimelineEvent } from '../types';

export type Severity = 'ALTA' | 'MEDIA' | 'BAIXA';

export type FindingCode =
  | 'PRECO_ACIMA_DA_LPU'
  | 'PRECO_SEM_LPU_VIGENTE'
  | 'QTD_FATURADA_MAIOR_QUE_MEDIDA'
  | 'TOTAL_DIVERGENTE'
  | 'EXECUCAO_EM_SUSPENSAO'
  | 'EXECUCAO_APOS_CORTE_ENCERRAMENTO'
  | 'EXECUCAO_FORA_DE_VIGENCIA'
  | 'FATURA_ORFA'
  | 'FATURA_ANTES_DO_BOLETIM'
  | 'ESTORNO_MAIOR_QUE_FATURA'
  | 'SALDO_ESTOURADO'
  | 'PRORROGACAO_SEM_VERBA'
  | 'ADITIVOS_ACIMA_DO_LIMITE'
  | 'SLA_ABAIXO_DA_META'
  | 'SLA_CRITICO'
  | 'MEDICAO_SEM_APROVACAO_DE_CAMPO';

export type SubjectType = 'CONTRATO' | 'BOLETIM' | 'LANCAMENTO' | 'DOCUMENTO_FISCAL';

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
  /** Stable id, e.g. "geral.preco-acima-lpu". A pack overrides or disables a rule by this id. */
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
