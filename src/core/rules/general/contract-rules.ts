import { Finding, Rule } from '../types';

/** Addenda (1 + 2) above a share of the initial ceiling. The limit is a category parameter (assumption). */
export const addendaAboveLimit: Rule = {
  id: 'geral.aditivos-acima-limite',
  evaluate(ctx) {
    const c = ctx.contract;
    const total = (c.addendum1Cents ?? 0) + (c.addendum2Cents ?? 0);
    if (c.ceilingCents <= 0 || total <= 0) return [];
    const pct = (total / c.ceilingCents) * 100;
    if (pct <= ctx.params.addendumLimitPct) return [];
    const f: Finding = {
      code: 'ADITIVOS_ACIMA_DO_LIMITE', severity: 'MEDIA', ruleId: 'geral.aditivos-acima-limite',
      subjectType: 'CONTRATO', subjectId: c.code,
      impactCents: total - Math.floor((c.ceilingCents * ctx.params.addendumLimitPct) / 100),
      evidence: { addendaCents: total, ceilingCents: c.ceilingCents, pct: Math.round(pct * 100) / 100, limitPct: ctx.params.addendumLimitPct },
    };
    return [f];
  },
};

/** Raw SLA minus the category deflator, compared with the target. */
export const slaBelowTarget: Rule = {
  id: 'geral.sla-abaixo-meta',
  evaluate(ctx) {
    const out: Finding[] = [];
    for (const m of ctx.measurements) {
      if (m.slaPct === null) continue;
      const effective = Math.round((m.slaPct - ctx.params.slaDeflatorPp) * 100) / 100;
      if (effective < ctx.params.slaTargetPct) {
        out.push({
          code: 'SLA_ABAIXO_DA_META', severity: 'MEDIA', ruleId: 'geral.sla-abaixo-meta',
          subjectType: 'BOLETIM', subjectId: String(m.id), impactCents: null,
          evidence: { rawPct: m.slaPct, deflatorPp: ctx.params.slaDeflatorPp, effectivePct: effective, targetPct: ctx.params.slaTargetPct },
        });
      }
    }
    return out;
  },
};
