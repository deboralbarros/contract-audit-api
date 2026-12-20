import { findOverReversals } from '../../balance/ledger';
import { Finding, Rule } from '../types';

/**
 * One finding per contract (natural key: code + contract). It is raised when the CURRENT balance is
 * negative, so a later reversal that restores the balance clears it. Evidence is the invoice entry
 * that broke the ceiling in the current breach; impact is the current excess over the ceiling.
 * When that invoice covers a service executed inside an extension granted without new funds, the
 * code is EXTENSION_WITHOUT_FUNDS instead of BALANCE_EXCEEDED.
 */
export const balanceOverrun: Rule = {
  id: 'general.balance',
  evaluate(ctx) {
    const byId = new Map(ctx.invoices.map((i) => [i.id, i]));
    let breaker: (typeof ctx.ledger)[number] | null = null;
    let prevOverrun = false;
    for (const e of ctx.ledger) {
      if (!e.overrun) breaker = null;
      else if (!prevOverrun) breaker = e; // only an invoice can raise consumption, so only an invoice can start a breach
      prevOverrun = e.overrun;
    }
    const last = ctx.ledger[ctx.ledger.length - 1];
    // A breaker still set means the last entry is still overrun: the breach is current.
    if (!last || !breaker) return [];
    const inv = byId.get(breaker.movementId)!;
    const exec = ctx.links.get(inv.id)?.measurement?.executionDate ?? null;
    const inExtension = exec ? ctx.stateAt(exec).inExtension : false;
    const f: Finding = {
      code: inExtension ? 'EXTENSION_WITHOUT_FUNDS' : 'BALANCE_EXCEEDED',
      severity: 'HIGH', ruleId: 'general.balance',
      subjectType: 'CONTRACT', subjectId: ctx.contract.code,
      impactCents: -last.balanceCents,
      evidence: {
        breakingEntryId: inv.id, docNumber: inv.docNumber, issueDate: breaker.date, entryTotalCents: inv.totalCents,
        ceilingAtBreakCents: breaker.ceilingCents, consumedAtBreakCents: breaker.cumulativeConsumedCents,
        currentCeilingCents: last.ceilingCents, currentConsumedCents: last.cumulativeConsumedCents, currentBalanceCents: last.balanceCents,
        executionDate: exec, hasUnconfirmedAddendum: ctx.stateAt(breaker.date).hasUnconfirmedAddendum,
      },
    };
    return [f];
  },
};

/** Reversals under one nr_doc_miro that exceed what that document invoiced. */
export const reversalAboveInvoice: Rule = {
  id: 'general.reversal-exceeds-invoice',
  evaluate(ctx) {
    const movements = ctx.invoices
      .filter((i) => i.issueDate !== null)
      .map((i) => ({ id: i.id, docNumber: i.docNumber, type: i.type, issueDate: i.issueDate as string, absAmountCents: i.totalCents }));
    return findOverReversals(movements).map<Finding>((r) => ({
      code: 'REVERSAL_EXCEEDS_INVOICE', severity: 'HIGH', ruleId: 'general.reversal-exceeds-invoice',
      subjectType: 'FISCAL_DOCUMENT', subjectId: r.docNumber, impactCents: r.reversedCents - r.invoicedCents,
      evidence: { invoicedCents: r.invoicedCents, reversedCents: r.reversedCents, movementId: r.movementId },
    }));
  },
};
