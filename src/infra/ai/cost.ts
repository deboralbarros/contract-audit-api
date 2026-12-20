export interface Pricing {
  /** USD per 1,000,000 input tokens. */
  inputPerMillion: number;
  /** USD per 1,000,000 output tokens (thinking tokens are billed as output). */
  outputPerMillion: number;
}

/**
 * ESTIMATE, not an invoice. Standard paid tier of gemini-3.5-flash-lite as read on 2026-12-19 from
 * https://ai.google.dev/gemini-api/docs/pricing (redirects to https://aistudio.google.com/docs/pricing).
 * Configurable via AI_PRICE_INPUT_PER_M_USD / AI_PRICE_OUTPUT_PER_M_USD because prices change.
 */
export const DEFAULT_PRICING: Pricing = { inputPerMillion: 0.3, outputPerMillion: 2.5 };

/** Conservative pre-call estimate: ~4 characters per token for Portuguese, plus the fixed prompt, plus the output reserve. */
export const PROMPT_OVERHEAD_TOKENS = 450;
export const estimateInputTokens = (documentText: string): number => Math.ceil(documentText.length / 4) + PROMPT_OVERHEAD_TOKENS;

export const costUsd = (u: { inputTokens: number; outputTokens: number }, p: Pricing): number =>
  (u.inputTokens * p.inputPerMillion + u.outputTokens * p.outputPerMillion) / 1_000_000;
