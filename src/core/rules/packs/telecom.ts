import { toHundredths } from '../../money/scaled';
import { CategoryPack, Finding, Rule } from '../types';

const SLA_CRITICAL_BELOW_PCT = 90;

/** TELECOM-only rule: effective SLA below 90% is critical, not just below target. */
const slaCritical: Rule = {
  id: 'telecom.sla-critical',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      if (m.slaPct === null) continue;
      // Same resolution as the general SLA rule (hundredths of a point, integers), so both agree at the boundary.
      const effective100 = toHundredths(m.slaPct) - toHundredths(ctx.params.slaDeflatorPp);
      const effective = effective100 / 100;
      if (effective100 < SLA_CRITICAL_BELOW_PCT * 100) {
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
