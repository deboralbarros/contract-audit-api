import { Finding, FindingCode, Rule } from '../types';

const BY_STATUS: Record<string, FindingCode | undefined> = {
  SUSPENDED: 'EXECUTION_DURING_SUSPENSION',
  TERMINATED: 'EXECUTION_AFTER_CUTOFF',
  OUT_OF_TERM: 'EXECUTION_OUT_OF_TERM',
};

/**
 * Billed service executed while the contract was suspended, after the closure cutoff, or out of term.
 * State is resolved on the EXECUTION date: a residual invoice issued after the cutoff for a service
 * executed up to the cutoff is valid.
 */
export const executionValidity: Rule = {
  id: 'general.execution-validity',
  evaluate(ctx) {
    // Net per bulletin (invoices minus reversals), like the balance and quantity rules: a service that was billed
    // and fully reversed has no financial impact, so it is not an exception.
    const billed = new Map<number, { total: number; docs: Set<string> }>();
    for (const { invoice, measurement } of ctx.links.values()) {
      if (!measurement) continue;
      const cur = billed.get(measurement.id) ?? { total: 0, docs: new Set<string>() };
      cur.total += invoice.type === 'INVOICE' ? invoice.totalCents : -invoice.totalCents;
      if (invoice.type === 'INVOICE') cur.docs.add(invoice.docNumber);
      billed.set(measurement.id, cur);
    }
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      const b = billed.get(m.id);
      if (!b || b.total <= 0 || !m.executionDate) continue;
      const state = ctx.stateAt(m.executionDate);
      const code = BY_STATUS[state.status];
      if (!code) continue;
      out.push({
        code, severity: 'HIGH', ruleId: 'general.execution-validity',
        subjectType: 'BULLETIN', subjectId: String(m.id), impactCents: b.total,
        evidence: {
          executionDate: m.executionDate, status: state.status, closureCutoff: state.closureCutoff,
          suspensionStart: state.suspension?.startDate ?? null, suspensionEnd: state.suspension?.endDate ?? null,
          termEnd: state.termEnd, docs: [...b.docs].join(','),
        },
      });
    }
    return out;
  },
};
