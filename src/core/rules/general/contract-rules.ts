import { toHundredths } from '../../money/scaled';
import { Finding, Rule } from '../types';

/** Addenda (1 + 2) above a share of the initial ceiling. The limit is a category parameter (assumption). */
export const addendaAboveLimit: Rule = {
  id: 'general.addenda-above-limit',
  evaluate(ctx) {
    const c = ctx.contract;
    const total = (c.addendum1Cents ?? 0) + (c.addendum2Cents ?? 0);
    if (c.ceilingCents <= 0 || total <= 0) return [];
    // Integers only: total/ceiling <= limit%  <=>  total * 10000 <= ceiling * limit(in hundredths of a point).
    const limit100 = BigInt(toHundredths(ctx.params.addendumLimitPct));
    if (BigInt(total) * 10000n <= BigInt(c.ceilingCents) * limit100) return [];
    const pct = (total / c.ceilingCents) * 100; // display only
    const f: Finding = {
      code: 'ADDENDA_ABOVE_LIMIT', severity: 'MEDIUM', ruleId: 'general.addenda-above-limit',
      subjectType: 'CONTRACT', subjectId: c.code,
      impactCents: total - Number((BigInt(c.ceilingCents) * limit100) / 10000n),
      evidence: { addendaCents: total, ceilingCents: c.ceilingCents, pct: Math.round(pct * 100) / 100, limitPct: ctx.params.addendumLimitPct },
    };
    return [f];
  },
};

/** Raw SLA minus the category deflator, compared with the target. */
export const slaBelowTarget: Rule = {
  id: 'general.sla-below-target',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      if (m.slaPct === null) continue;
      const effective100 = toHundredths(m.slaPct) - toHundredths(ctx.params.slaDeflatorPp); // integers: no float drift
      const effective = effective100 / 100;
      if (effective100 < toHundredths(ctx.params.slaTargetPct)) {
        out.push({
          code: 'SLA_BELOW_TARGET', severity: 'MEDIUM', ruleId: 'general.sla-below-target',
          subjectType: 'BULLETIN', subjectId: String(m.id), impactCents: null,
          evidence: { rawPct: m.slaPct, deflatorPp: ctx.params.slaDeflatorPp, effectivePct: effective, targetPct: ctx.params.slaTargetPct },
        });
      }
    }
    return out;
  },
};
