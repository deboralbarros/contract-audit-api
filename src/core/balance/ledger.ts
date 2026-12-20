import { IsoDate } from '../dates/br-date';
import { Cents } from '../money/money';

export type MovementType = 'INVOICE' | 'REVERSAL';

export interface Movement {
  id: number;
  docNumber: string;
  type: MovementType;
  issueDate: IsoDate;
  /** Always the absolute value as stored in the source. */
  absAmountCents: Cents;
}

/** Source stores REVERSAL as a positive number: the sign is applied here, once. */
export function signedAmount(type: MovementType, absAmountCents: Cents): Cents {
  const abs = Math.abs(absAmountCents);
  return type === 'REVERSAL' ? -abs : abs;
}

export interface LedgerEntry {
  movementId: number;
  date: IsoDate;
  signedCents: Cents;
  cumulativeConsumedCents: Cents;
  ceilingCents: Cents;
  balanceCents: Cents;
  overrun: boolean;
}

const TYPE_ORDER: Record<MovementType, number> = { INVOICE: 0, REVERSAL: 1 };

/**
 * Chronological ledger: balance = ceiling in effect on the movement date minus net consumption.
 * Ceiling is injected so addenda apply from their effect date, not retroactively.
 */
export function buildLedger(movements: Movement[], ceilingOn: (date: IsoDate) => Cents): LedgerEntry[] {
  const ordered = [...movements].sort(
    (a, b) => (a.issueDate < b.issueDate ? -1 : a.issueDate > b.issueDate ? 1 : TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.id - b.id),
  );
  let cumulative = 0;
  return ordered.map((m) => {
    const signed = signedAmount(m.type, m.absAmountCents);
    cumulative += signed;
    const ceiling = ceilingOn(m.issueDate);
    const balance = ceiling - cumulative;
    return { movementId: m.id, date: m.issueDate, signedCents: signed, cumulativeConsumedCents: cumulative, ceilingCents: ceiling, balanceCents: balance, overrun: balance < 0 };
  });
}

export interface OverReversal {
  docNumber: string;
  movementId: number;
  invoicedCents: Cents;
  reversedCents: Cents;
}

/**
 * Per nr_doc_miro (which may carry several entries): a reversal that takes the document's net
 * below zero reverses more than was invoiced.
 */
export function findOverReversals(movements: Movement[]): OverReversal[] {
  const byDoc = new Map<string, Movement[]>();
  for (const m of movements) byDoc.set(m.docNumber, [...(byDoc.get(m.docNumber) ?? []), m]);
  const out: OverReversal[] = [];
  for (const [doc, list] of byDoc) {
    list.sort((a, b) => (a.issueDate < b.issueDate ? -1 : a.issueDate > b.issueDate ? 1 : TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.id - b.id));
    let invoiced = 0;
    let reversed = 0;
    let flagged = false;
    for (const m of list) {
      if (m.type === 'INVOICE') invoiced += m.absAmountCents;
      else {
        reversed += m.absAmountCents;
        if (reversed > invoiced && !flagged) {
          out.push({ docNumber: doc, movementId: m.id, invoicedCents: invoiced, reversedCents: reversed });
          flagged = true;
        }
      }
    }
  }
  return out;
}

export interface OpeningCheck {
  declaredCents: Cents | null;
  /** Values the declared initial balance may legitimately equal (see DECISIONS.md). */
  acceptableCents: Cents[];
  diverges: boolean;
}

/**
 * vl_saldo_calculado is only the initial balance: it may equal the initial ceiling or the ceiling plus all
 * addenda (the source does not say which, and addenda have no dates). Anything else is reviewed, never used.
 */
export function checkOpeningBalance(declared: Cents | null, acceptableCents: Cents[]): OpeningCheck {
  return { declaredCents: declared, acceptableCents, diverges: declared !== null && !acceptableCents.includes(declared) };
}
