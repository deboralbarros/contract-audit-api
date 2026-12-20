import { CategoryPack, Finding, Rule } from '../types';

/** OBRAS-only rule: a billed bulletin needs a field approval date. */
const missingFieldApproval: Rule = {
  id: 'obras.medicao-sem-aprovacao',
  evaluate(ctx) {
    const out: Finding[] = [];
    const billed = new Set([...ctx.links.values()].filter((l) => l.invoice.type === 'FATURA' && l.measurement).map((l) => l.measurement!.id));
    for (const m of ctx.measurements) {
      if (billed.has(m.id) && m.approvalDate === null) {
        out.push({
          code: 'MEDICAO_SEM_APROVACAO_DE_CAMPO', severity: 'MEDIA', ruleId: 'obras.medicao-sem-aprovacao',
          subjectType: 'BOLETIM', subjectId: String(m.id), impactCents: null, evidence: { executionDate: m.executionDate },
        });
      }
    }
    return out;
  },
};

export const obrasPack: CategoryPack = {
  category: 'OBRAS',
  // Assumption (see DECISIONS.md): stricter addendum limit for works.
  params: { addendumLimitPct: 25 },
  // SLA is not a works metric.
  disabled: ['geral.sla-abaixo-meta'],
  extraRules: [missingFieldApproval],
};
