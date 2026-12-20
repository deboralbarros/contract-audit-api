import { IsoDate, isWithin } from '../dates/br-date';
import { Cents } from '../money/money';
import { ContractInput, TimelineEvent } from '../types';

export type ContractStatus = 'VIGENTE' | 'SUSPENSO' | 'ENCERRADO' | 'FORA_DE_VIGENCIA' | 'VIGENCIA_INDEFINIDA';

export interface ContractState {
  date: IsoDate;
  status: ContractStatus;
  /** Date falls after the original end but within the extension (term extended without new funds). */
  inExtension: boolean;
  termEnd: IsoDate | null;
  suspension: { startDate: IsoDate; endDate: IsoDate } | null;
  closureCutoff: IsoDate | null;
  /** Initial ceiling plus addenda already in effect on the date. */
  ceilingCents: Cents;
  /** Some addendum in effect was placed without a stated effect date. */
  hasUnconfirmedAddendum: boolean;
}

export function ceilingAt(contract: ContractInput, events: TimelineEvent[], date: IsoDate): Cents {
  return events
    .filter((e) => e.type === 'ADITIVO_VALOR' && e.effectiveDate <= date)
    .reduce((sum, e) => sum + (e.amountCents ?? 0), contract.ceilingCents);
}

/** Resolves the contract state on a given date (the service execution date, not the invoice date). */
export function resolveStateAt(contract: ContractInput, events: TimelineEvent[], date: IsoDate): ContractState {
  const termEnd = contract.extensionEndDate ?? contract.originalEndDate;
  const cutoffs = events.filter((e) => e.type === 'ENCERRAMENTO').map((e) => e.effectiveDate).sort();
  const closureCutoff = cutoffs[0] ?? null;
  const suspension =
    events
      .filter((e) => e.type === 'SUSPENSAO' && e.endDate !== null && isWithin(date, e.effectiveDate, e.endDate))
      .map((e) => ({ startDate: e.effectiveDate, endDate: e.endDate as IsoDate }))[0] ?? null;
  const inExtension = !!(contract.originalEndDate && contract.extensionEndDate && date > contract.originalEndDate && date <= contract.extensionEndDate);

  let status: ContractStatus;
  if (!contract.startDate) status = 'VIGENCIA_INDEFINIDA';
  else if (date < contract.startDate) status = 'FORA_DE_VIGENCIA';
  else if (closureCutoff && date > closureCutoff && (termEnd === null || closureCutoff <= termEnd)) status = 'ENCERRADO';
  else if (termEnd && date > termEnd) status = 'FORA_DE_VIGENCIA';
  else if (suspension) status = 'SUSPENSO';
  else status = 'VIGENTE';

  return {
    date, status, inExtension, termEnd, suspension, closureCutoff,
    ceilingCents: ceilingAt(contract, events, date),
    hasUnconfirmedAddendum: events.some((e) => e.type === 'ADITIVO_VALOR' && e.needsReview && e.effectiveDate <= date),
  };
}
