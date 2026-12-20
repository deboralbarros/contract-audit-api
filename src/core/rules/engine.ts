import { GENERAL_RULES } from './general';
import { PackRegistry } from './registry';
import { CategoryParams, CategoryPack, DEFAULT_PARAMS, Finding, naturalKey, Rule, RuleContext } from './types';

/** Params and rule list for a category: general rules, minus disabled, with overrides, plus extras. */
export function resolveRuleSet(pack: CategoryPack | null): { params: CategoryParams; rules: Rule[] } {
  const params = { ...DEFAULT_PARAMS, ...(pack?.params ?? {}) };
  const disabled = new Set(pack?.disabled ?? []);
  const rules = GENERAL_RULES.filter((r) => !disabled.has(r.id)).map((r) => pack?.overrides?.[r.id] ?? r);
  return { params, rules: [...rules, ...(pack?.extraRules ?? [])] };
}

export class RuleEngine {
  constructor(private readonly registry: PackRegistry) {}

  paramsFor(category: string): CategoryParams {
    return resolveRuleSet(this.registry.resolve(category)).params;
  }

  /** Runs the category's rules. Deduplicates by natural key so a finding is never reported twice. */
  run(category: string, buildCtx: (params: CategoryParams) => RuleContext): Finding[] {
    const { params, rules } = resolveRuleSet(this.registry.resolve(category));
    const ctx = buildCtx(params);
    const seen = new Map<string, Finding>();
    for (const rule of rules) {
      for (const f of rule.evaluate(ctx)) if (!seen.has(naturalKey(f))) seen.set(naturalKey(f), f);
    }
    return [...seen.values()].sort((a, b) => naturalKey(a).localeCompare(naturalKey(b)));
  }
}
