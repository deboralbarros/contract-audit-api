import { buildLedger, Movement } from '../balance/ledger';
import { IsoDate } from '../dates/br-date';
import { Invoice, Measurement } from '../normalize/rows';
import { PriceBook } from '../pricing/price-versions';
import { ceilingAt, resolveStateAt } from '../timeline/state';
import { ContractInput, ReviewItem, TimelineEvent } from '../types';
import { CategoryParams, InvoiceLink, RuleContext } from './types';

/**
 * Links each invoice entry to a field bulletin.
 * - explicit id_boletim_ref: linked (or orphan if the bulletin does not exist);
 * - NULL ref (invoice preceded the bulletin): linked by inference ONLY when exactly one unreferenced
 *   bulletin has the same quantity; several candidates are ambiguous and go to review;
 * - REVERSAL without ref inherits the bulletin of a INVOICE under the same nr_doc_miro.
 */
export function linkInvoices(measurements: Measurement[], invoices: Invoice[]): { links: Map<number, InvoiceLink>; reviews: ReviewItem[] } {
  const reviews: ReviewItem[] = [];
  const links = new Map<number, InvoiceLink>();
  const byId = new Map(measurements.map((m) => [m.id, m]));
  const referenced = new Set(invoices.filter((i) => i.boletimRef !== null).map((i) => i.boletimRef as number));
  const taken = new Set<number>();
  const ordered = [...invoices].sort((a, b) => (a.type === b.type ? a.id - b.id : a.type === 'INVOICE' ? -1 : 1));

  for (const inv of ordered) {
    if (inv.boletimRef !== null) {
      const m = byId.get(inv.boletimRef) ?? null;
      links.set(inv.id, { invoice: inv, measurement: m, status: m ? 'LINKED' : 'ORPHAN' });
      continue;
    }
    if (inv.type === 'REVERSAL') {
      const sibling = [...links.values()].find((l) => l.invoice.docNumber === inv.docNumber && l.invoice.type === 'INVOICE' && l.measurement);
      links.set(inv.id, { invoice: inv, measurement: sibling?.measurement ?? null, status: sibling ? 'INFERRED' : 'ORPHAN' });
      continue;
    }
    const candidates = measurements.filter((m) => !referenced.has(m.id) && !taken.has(m.id) && m.qty === inv.qty);
    if (candidates.length === 1) {
      taken.add(candidates[0].id);
      links.set(inv.id, { invoice: inv, measurement: candidates[0], status: 'INFERRED' });
    } else if (candidates.length > 1) {
      links.set(inv.id, { invoice: inv, measurement: null, status: 'AMBIGUOUS' });
      reviews.push({ code: 'AMBIGUOUS_INVOICE_LINK', source: `tb_faturas_sap#${inv.id}`, excerpt: `boletins ${candidates.map((c) => c.id).join(', ')}` });
    } else {
      links.set(inv.id, { invoice: inv, measurement: null, status: 'ORPHAN' });
    }
  }
  return { links, reviews };
}

export function buildRuleContext(args: {
  contract: ContractInput;
  events: TimelineEvent[];
  priceBook: PriceBook;
  measurements: Measurement[];
  invoices: Invoice[];
  params: CategoryParams;
  today: IsoDate;
}): { ctx: RuleContext; reviews: ReviewItem[] } {
  const { links, reviews } = linkInvoices(args.measurements, args.invoices);
  const movements: Movement[] = args.invoices
    .filter((i) => i.issueDate !== null)
    .map((i) => ({ id: i.id, docNumber: i.docNumber, type: i.type, issueDate: i.issueDate as IsoDate, absAmountCents: i.totalCents }));
  const ledger = buildLedger(movements, (d) => ceilingAt(args.contract, args.events, d));
  return {
    reviews,
    ctx: { ...args, links, ledger, stateAt: (d) => resolveStateAt(args.contract, args.events, d) },
  };
}
