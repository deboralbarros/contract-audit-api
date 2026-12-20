import { CategoryPack, Finding, Rule } from '../types';

/** TELECOM-only rule: effective SLA below 90% is critical, not just below target. */
const slaCritical: Rule = {
  id: 'telecom.sla-critical',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      if (m.slaPct === null) continue;
      const effective = m.slaPct - ctx.params.slaDeflatorPp;
      if (effective < 90) {
        out.push({
          code: 'SLA_CRITICAL', severity: 'HIGH', ruleId: 'telecom.sla-critical', subjectType: 'BULLETIN',
          subjectId: String(m.id), impactCents: null, evidence: { rawPct: m.slaPct, effectivePct: effective },
        });
      }
    }
    return out;
  },
};

export const telecomPack: CategoryPack = {
  category: 'TELECOM',
  params: { slaDeflatorPp: 1 },
  extraRules: [slaCritical],
};
