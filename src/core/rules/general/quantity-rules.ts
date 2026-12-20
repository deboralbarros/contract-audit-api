import { toMilli } from '../../money/scaled';
import { Finding, Rule } from '../types';

interface Line { milli: number; unitCents: number }

/**
 * Value of the last `excessMilli` thousandths billed, each line at ITS OWN price. The measured quantity covers the
 * first lines billed; reversals take quantity back from the latest lines first. Rounded half up once, at the end.
 */
function valueOfExcess(invoices: { qty: number; unitPriceCents: number }[], reversalsMilli: number, excessMilli: number): number {
  const stack: Line[] = invoices.map((i) => ({ milli: toMilli(i.qty), unitCents: i.unitPriceCents }));
  let toTake = reversalsMilli;
  for (let i = stack.length - 1; i >= 0 && toTake > 0; i--) {
    const cut = Math.min(stack[i].milli, toTake);
    stack[i].milli -= cut;
    toTake -= cut;
  }
  let left = excessMilli;
  let raw = 0n; // cents * thousandths, exact
  for (let i = stack.length - 1; i >= 0 && left > 0; i--) {
    const take = Math.min(stack[i].milli, left);
    raw += BigInt(stack[i].unitCents) * BigInt(take);
    left -= take;
  }
  return Number((raw + 500n) / 1000n);
}

/** Net billed quantity (INVOICE minus REVERSAL, over every entry linked to the bulletin) above the measured quantity. */
export const quantityAboveMeasured: Rule = {
  id: 'general.billed-qty-exceeds-measured',
  evaluate(ctx) {
    const byBulletin = new Map<number, { invoices: { id: number; qty: number; unitPriceCents: number }[]; reversalsMilli: number }>();
    for (const { invoice, measurement } of ctx.links.values()) {
      if (!measurement) continue;
      const cur = byBulletin.get(measurement.id) ?? { invoices: [], reversalsMilli: 0 };
      if (invoice.type === 'INVOICE') cur.invoices.push({ id: invoice.id, qty: invoice.qty, unitPriceCents: invoice.unitPriceCents });
      else cur.reversalsMilli += toMilli(invoice.qty);
      byBulletin.set(measurement.id, cur);
    }
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      const b = byBulletin.get(m.id);
      if (!b) continue;
      b.invoices.sort((x, y) => x.id - y.id);
      const netMilli = b.invoices.reduce((sum, i) => sum + toMilli(i.qty), 0) - b.reversalsMilli;
      const excessMilli = netMilli - toMilli(m.qty); // integers: 0.1 + 0.2 equals 0.3 here
      if (excessMilli > 0) {
        out.push({
          code: 'BILLED_QTY_EXCEEDS_MEASURED', severity: 'HIGH', ruleId: 'general.billed-qty-exceeds-measured',
          subjectType: 'BULLETIN', subjectId: String(m.id), impactCents: valueOfExcess(b.invoices, b.reversalsMilli, excessMilli),
          evidence: { measuredQty: m.qty, billedQty: netMilli / 1000 },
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
