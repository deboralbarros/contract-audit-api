import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  AUDIT_TODAY: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'AUDIT_TODAY must be YYYY-MM-DD'),
  API_PORT: z.coerce.number().int().default(3002),
  JWT_SECRET: z.string().min(8),
  GEMINI_MODE: z.enum(['mock', 'real']).default('mock'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_FIRST_CHUNK_MS: z.coerce.number().int().positive().default(8000),
  GEMINI_TIMEOUT_TOTAL_MS: z.coerce.number().int().positive().default(30000),
  AI_MAX_TOKENS_PER_RUN: z.coerce.number().int().positive().default(200000),
  AI_MAX_COST_USD_PER_RUN: z.coerce.number().positive().default(1),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(2048),
  /** Estimate only: see src/infra/ai/cost.ts for source and date. */
  AI_PRICE_INPUT_PER_M_USD: z.coerce.number().nonnegative().default(0.3),
  AI_PRICE_OUTPUT_PER_M_USD: z.coerce.number().nonnegative().default(2.5),
  AI_RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(3),
  AI_RETRY_BASE_DELAY_MS: z.coerce.number().int().nonnegative().default(500),
  AI_BREAKER_FAILURE_THRESHOLD: z.coerce.number().int().min(1).default(5),
  AI_BREAKER_COOLDOWN_MS: z.coerce.number().int().positive().default(60000),
});

export type AppConfig = z.infer<typeof schema>;

/** Validates the environment once at startup. "Today" is configuration, never the system clock. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`invalid environment: ${issues}`);
  }
  if (parsed.data.GEMINI_MODE === 'real' && !parsed.data.GEMINI_API_KEY) {
    throw new Error('invalid environment: GEMINI_MODE=real requires GEMINI_API_KEY');
  }
  return parsed.data;
}
