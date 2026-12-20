import { multiplyCents } from '../../money/money';
import { Finding, Rule } from '../types';

/** Net billed quantity (FATURA minus ESTORNO, over every entry linked to the bulletin) above the measured quantity. */
export const quantityAboveMeasured: Rule = {
  id: 'geral.qtd-faturada-maior-medida',
  evaluate(ctx) {
    const net = new Map<number, { qty: number; unit: number }>();
    for (const { invoice, measurement } of ctx.links.values()) {
      if (!measurement) continue;
      const cur = net.get(measurement.id) ?? { qty: 0, unit: 0 };
      cur.qty += invoice.type === 'FATURA' ? invoice.qty : -invoice.qty;
      if (invoice.type === 'FATURA') cur.unit = invoice.unitPriceCents;
      net.set(measurement.id, cur);
    }
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      const n = net.get(m.id);
      if (n && n.qty > m.qty) {
        out.push({
          code: 'QTD_FATURADA_MAIOR_QUE_MEDIDA', severity: 'ALTA', ruleId: 'geral.qtd-faturada-maior-medida',
          subjectType: 'BOLETIM', subjectId: String(m.id), impactCents: multiplyCents(n.unit, n.qty - m.qty),
          evidence: { measuredQty: m.qty, billedQty: n.qty },
        });
      }
    }
    return out;
  },
};

/** Invoice with no bulletin at all (orphan), or issued before the bulletin was approved. */
export const invoiceLinkage: Rule = {
  id: 'geral.vinculo-fatura-boletim',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const l of ctx.links.values()) {
      const inv = l.invoice;
      if (inv.type !== 'FATURA') continue;
      if (l.status === 'ORPHAN') {
        out.push({
          code: 'FATURA_ORFA', severity: 'MEDIA', ruleId: 'geral.vinculo-fatura-boletim',
          subjectType: 'LANCAMENTO', subjectId: String(inv.id), impactCents: inv.totalCents,
          evidence: { docNumber: inv.docNumber, boletimRef: inv.boletimRef, issueDate: inv.issueDate },
        });
      } else if (l.status === 'INFERRED' && l.measurement?.approvalDate && inv.issueDate && inv.issueDate < l.measurement.approvalDate) {
        out.push({
          code: 'FATURA_ANTES_DO_BOLETIM', severity: 'MEDIA', ruleId: 'geral.vinculo-fatura-boletim',
          subjectType: 'LANCAMENTO', subjectId: String(inv.id), impactCents: null,
          evidence: { docNumber: inv.docNumber, issueDate: inv.issueDate, approvalDate: l.measurement.approvalDate, boletim: l.measurement.id },
        });
      }
    }
    return out;
  },
};
