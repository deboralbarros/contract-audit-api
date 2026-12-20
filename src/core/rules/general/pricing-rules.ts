import { multiplyCents } from '../../money/money';
import { priceAt } from '../../pricing/price-versions';
import { Finding, Rule } from '../types';

/** Unit price charged above the LPU in force on the SERVICE EXECUTION date (not the invoice date). */
export const priceAboveLpu: Rule = {
  id: 'geral.preco-acima-lpu',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const { invoice, measurement } of ctx.links.values()) {
      if (invoice.type !== 'FATURA' || !measurement?.executionDate) continue;
      const lpu = priceAt(ctx.priceBook, measurement.itemCode, measurement.executionDate);
      if (!lpu) {
        out.push({
          code: 'PRECO_SEM_LPU_VIGENTE', severity: 'MEDIA', ruleId: 'geral.preco-sem-lpu',
          subjectType: 'LANCAMENTO', subjectId: String(invoice.id), impactCents: null,
          evidence: { item: measurement.itemCode, executionDate: measurement.executionDate, chargedCents: invoice.unitPriceCents },
        });
        continue;
      }
      const diff = invoice.unitPriceCents - lpu.unitPriceCents;
      if (diff > ctx.params.priceToleranceCents) {
        out.push({
          code: 'PRECO_ACIMA_DA_LPU', severity: 'ALTA', ruleId: 'geral.preco-acima-lpu',
          subjectType: 'LANCAMENTO', subjectId: String(invoice.id), impactCents: multiplyCents(diff, invoice.qty),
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
  id: 'geral.total-divergente',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const inv of ctx.invoices) {
      const expected = multiplyCents(inv.unitPriceCents, inv.qty);
      if (expected !== inv.totalCents) {
        out.push({
          code: 'TOTAL_DIVERGENTE', severity: 'MEDIA', ruleId: 'geral.total-divergente',
          subjectType: 'LANCAMENTO', subjectId: String(inv.id), impactCents: Math.abs(inv.totalCents - expected),
          evidence: { expectedCents: expected, totalCents: inv.totalCents, qty: inv.qty, unitPriceCents: inv.unitPriceCents },
        });
      }
    }
    return out;
  },
};
