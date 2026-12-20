import { Cents } from './money/money';
import { IsoDate } from './dates/br-date';

export type EventType =
  | 'INICIO'
  | 'FIM_ORIGINAL'
  | 'PRORROGACAO'
  | 'ADITIVO_VALOR'
  | 'SUSPENSAO'
  | 'ENCERRAMENTO';

export type EventOrigin = 'ORIGEM_ESTRUTURADA' | 'TEXTO_PARSEADO' | 'IA_APROVADA' | 'HUMANO';

/** Reasons a piece of data goes to manual review instead of being presumed. */
export type ReviewCode =
  | 'DATA_INVALIDA'
  | 'DATA_INCONSISTENTE'
  | 'DATA_AUSENTE'
  | 'DATA_FUTURA'
  | 'FATURA_VINCULO_AMBIGUO'
  | 'TEXTO_SEM_DATA_RECONHECIVEL'
  | 'SUSPENSAO_PERIODO_INCOMPLETO'
  | 'SUSPENSAO_PERIODO_INVERTIDO'
  | 'ENCERRAMENTO_SEM_DATA_DE_CORTE'
  | 'CORTE_CONFLITANTE'
  | 'ADITIVO_SEM_INDICE'
  | 'ADITIVO_DATA_CONFLITANTE'
  | 'ADITIVO_SEM_DATA_EFEITO'
  | 'IA_DIVERGE_DO_PARSER'
  | 'SALDO_INICIAL_DIVERGENTE'
  | 'LPU_SOBREPOSTA'
  | 'LPU_SEM_INICIO';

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
  /** Only for SUSPENSAO (inclusive end) and PRORROGACAO (new term end). */
  endDate: IsoDate | null;
  amountCents: Cents | null;
  addendumIndex: 1 | 2 | null;
  origin: EventOrigin;
  sourceRef: string;
  quote: string | null;
  needsReview: boolean;
}
