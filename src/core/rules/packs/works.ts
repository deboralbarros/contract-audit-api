import { CategoryPack, Finding, Rule } from '../types';

/** WORKS-only rule: a billed bulletin needs a field approval date. */
const missingFieldApproval: Rule = {
  id: 'works.measurement-without-field-approval',
  evaluate(ctx) {
    const out: Finding[] = [];
    const billed = new Set([...ctx.links.values()].filter((l) => l.invoice.type === 'INVOICE' && l.measurement).map((l) => l.measurement!.id));
    for (const m of ctx.measurements) {
      if (billed.has(m.id) && m.approvalDate === null) {
        out.push({
          code: 'MEASUREMENT_WITHOUT_FIELD_APPROVAL', severity: 'MEDIUM', ruleId: 'works.measurement-without-field-approval',
          subjectType: 'BULLETIN', subjectId: String(m.id), impactCents: null, evidence: { executionDate: m.executionDate },
        });
      }
    }
    return out;
  },
};

export const worksPack: CategoryPack = {
  category: 'WORKS',
  // Assumption (see DECISIONS.md): stricter addendum limit for works.
  params: { addendumLimitPct: 25 },
  // SLA is not a works metric.
  disabled: ['general.sla-below-target'],
  extraRules: [missingFieldApproval],
};
