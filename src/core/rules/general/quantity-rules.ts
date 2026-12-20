import { multiplyCents } from '../../money/money';
import { Finding, Rule } from '../types';

/** Net billed quantity (INVOICE minus REVERSAL, over every entry linked to the bulletin) above the measured quantity. */
export const quantityAboveMeasured: Rule = {
  id: 'general.billed-qty-exceeds-measured',
  evaluate(ctx) {
    const net = new Map<number, { qty: number; unit: number }>();
    for (const { invoice, measurement } of ctx.links.values()) {
      if (!measurement) continue;
      const cur = net.get(measurement.id) ?? { qty: 0, unit: 0 };
      cur.qty += invoice.type === 'INVOICE' ? invoice.qty : -invoice.qty;
      if (invoice.type === 'INVOICE') cur.unit = invoice.unitPriceCents;
      net.set(measurement.id, cur);
    }
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      const n = net.get(m.id);
      if (n && n.qty > m.qty) {
        out.push({
          code: 'BILLED_QTY_EXCEEDS_MEASURED', severity: 'HIGH', ruleId: 'general.billed-qty-exceeds-measured',
          subjectType: 'BULLETIN', subjectId: String(m.id), impactCents: multiplyCents(n.unit, n.qty - m.qty),
          evidence: { measuredQty: m.qty, billedQty: n.qty },
        });
      }
    }
    return out;
  },
};

/** Invoice with no bulletin at all (orphan), or issued before the bulletin was approved. */
export const invoiceLinkage: Rule = {
  id: 'general.invoice-bulletin-link',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const l of ctx.links.values()) {
      const inv = l.invoice;
      if (inv.type !== 'INVOICE') continue;
      if (l.status === 'ORPHAN') {
        out.push({
          code: 'ORPHAN_INVOICE', severity: 'MEDIUM', ruleId: 'general.invoice-bulletin-link',
          subjectType: 'INVOICE_ENTRY', subjectId: String(inv.id), impactCents: inv.totalCents,
          evidence: { docNumber: inv.docNumber, boletimRef: inv.boletimRef, issueDate: inv.issueDate },
        });
      } else if (l.status === 'INFERRED' && l.measurement?.approvalDate && inv.issueDate && inv.issueDate < l.measurement.approvalDate) {
        out.push({
          code: 'INVOICE_BEFORE_BULLETIN', severity: 'MEDIUM', ruleId: 'general.invoice-bulletin-link',
          subjectType: 'INVOICE_ENTRY', subjectId: String(inv.id), impactCents: null,
          evidence: { docNumber: inv.docNumber, issueDate: inv.issueDate, approvalDate: l.measurement.approvalDate, boletim: l.measurement.id },
        });
      }
    }
    return out;
  },
};
