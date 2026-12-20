import { findOverReversals } from '../../balance/ledger';
import { Finding, Rule } from '../types';

/**
 * A FATURA that leaves the balance negative. When the service was executed inside an extension
 * granted without new funds, the finding is PRORROGACAO_SEM_VERBA instead of SALDO_ESTOURADO.
 */
export const balanceOverrun: Rule = {
  id: 'geral.saldo',
  evaluate(ctx) {
    const out: Finding[] = [];
    const byId = new Map(ctx.invoices.map((i) => [i.id, i]));
    for (const e of ctx.ledger) {
      const inv = byId.get(e.movementId);
      if (!inv || inv.type !== 'FATURA' || !e.overrun) continue;
      const exec = ctx.links.get(inv.id)?.measurement?.executionDate ?? null;
      const inExtension = exec ? ctx.stateAt(exec).inExtension : false;
      out.push({
        code: inExtension ? 'PRORROGACAO_SEM_VERBA' : 'SALDO_ESTOURADO', severity: 'ALTA', ruleId: 'geral.saldo',
        subjectType: 'LANCAMENTO', subjectId: String(inv.id), impactCents: Math.min(inv.totalCents, -e.balanceCents),
        evidence: {
          issueDate: e.date, ceilingCents: e.ceilingCents, consumedCents: e.cumulativeConsumedCents,
          balanceCents: e.balanceCents, executionDate: exec, hasUnconfirmedAddendum: ctx.stateAt(e.date).hasUnconfirmedAddendum,
        },
      });
    }
    return out;
  },
};

/** Reversals under one nr_doc_miro that exceed what that document invoiced. */
export const reversalAboveInvoice: Rule = {
  id: 'geral.estorno-maior-fatura',
  evaluate(ctx) {
    const movements = ctx.invoices
      .filter((i) => i.issueDate !== null)
      .map((i) => ({ id: i.id, docNumber: i.docNumber, type: i.type, issueDate: i.issueDate as string, absAmountCents: i.totalCents }));
    return findOverReversals(movements).map<Finding>((r) => ({
      code: 'ESTORNO_MAIOR_QUE_FATURA', severity: 'ALTA', ruleId: 'geral.estorno-maior-fatura',
      subjectType: 'DOCUMENTO_FISCAL', subjectId: r.docNumber, impactCents: r.reversedCents - r.invoicedCents,
      evidence: { invoicedCents: r.invoicedCents, reversedCents: r.reversedCents, movementId: r.movementId },
    }));
  },
};
