import { Finding, FindingCode, Rule } from '../types';

const BY_STATUS: Record<string, FindingCode | undefined> = {
  SUSPENSO: 'EXECUCAO_EM_SUSPENSAO',
  ENCERRADO: 'EXECUCAO_APOS_CORTE_ENCERRAMENTO',
  FORA_DE_VIGENCIA: 'EXECUCAO_FORA_DE_VIGENCIA',
};

/**
 * Billed service executed while the contract was suspended, after the closure cutoff, or out of term.
 * State is resolved on the EXECUTION date: a residual invoice issued after the cutoff for a service
 * executed up to the cutoff is valid.
 */
export const executionValidity: Rule = {
  id: 'geral.execucao-vigencia',
  evaluate(ctx) {
    const billed = new Map<number, { total: number; docs: Set<string> }>();
    for (const { invoice, measurement } of ctx.links.values()) {
      if (invoice.type !== 'FATURA' || !measurement) continue;
      const cur = billed.get(measurement.id) ?? { total: 0, docs: new Set<string>() };
      cur.total += invoice.totalCents;
      cur.docs.add(invoice.docNumber);
      billed.set(measurement.id, cur);
    }
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      const b = billed.get(m.id);
      if (!b || !m.executionDate) continue;
      const state = ctx.stateAt(m.executionDate);
      const code = BY_STATUS[state.status];
      if (!code) continue;
      out.push({
        code, severity: 'ALTA', ruleId: 'geral.execucao-vigencia',
        subjectType: 'BOLETIM', subjectId: String(m.id), impactCents: b.total,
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
