import { multiplyCents } from '../../money/money';
import { priceAt } from '../../pricing/price-versions';
import { Finding, Rule } from '../types';

/** Unit price charged above the LPU in force on the SERVICE EXECUTION date (not the invoice date). */
export const priceAboveLpu: Rule = {
  id: 'general.price-above-lpu',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const { invoice, measurement } of ctx.links.values()) {
      if (invoice.type !== 'INVOICE' || !measurement?.executionDate) continue;
      const lpu = priceAt(ctx.priceBook, measurement.itemCode, measurement.executionDate);
      if (!lpu) {
        out.push({
          code: 'NO_LPU_IN_FORCE', severity: 'MEDIUM', ruleId: 'general.no-lpu-in-force',
          subjectType: 'INVOICE_ENTRY', subjectId: String(invoice.id), impactCents: null,
          evidence: { item: measurement.itemCode, executionDate: measurement.executionDate, chargedCents: invoice.unitPriceCents },
        });
        continue;
      }
      const diff = invoice.unitPriceCents - lpu.unitPriceCents;
      if (diff > ctx.params.priceToleranceCents) {
        out.push({
          code: 'PRICE_ABOVE_LPU', severity: 'HIGH', ruleId: 'general.price-above-lpu',
          subjectType: 'INVOICE_ENTRY', subjectId: String(invoice.id), impactCents: multiplyCents(diff, invoice.qty),
          evidence: {
            item: measurement.itemCode, executionDate: measurement.executionDate, issueDate: invoice.issueDate,
            chargedCents: invoice.unitPriceCents, lpuCents: lpu.unitPriceCents, lpuValidFrom: lpu.validFrom, lpuSeq: lpu.seq,
          },
        });
      }
    }
    return out;
  },
};

/** vl_total_movimento must equal quantity x unit price (rounded half up to the cent). */
export const totalMismatch: Rule = {
  id: 'general.total-mismatch',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const inv of ctx.invoices) {
      const expected = multiplyCents(inv.unitPriceCents, inv.qty);
      if (expected !== inv.totalCents) {
        out.push({
          code: 'TOTAL_MISMATCH', severity: 'MEDIUM', ruleId: 'general.total-mismatch',
          subjectType: 'INVOICE_ENTRY', subjectId: String(inv.id), impactCents: Math.abs(inv.totalCents - expected),
          evidence: { expectedCents: expected, totalCents: inv.totalCents, qty: inv.qty, unitPriceCents: inv.unitPriceCents },
        });
      }
    }
    return out;
  },
};
