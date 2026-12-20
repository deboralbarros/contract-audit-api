import { z } from 'zod';
import { ProposedEvent } from '../../core/legal-text/verify-proposal';
import { AiInvalidOutputError } from './errors';

const nullish = <T extends z.ZodTypeAny>(s: T) => s.nullish().transform((v) => v ?? null);

export const aiOutputSchema = z.object({
  events: z.array(
    z.object({
      type: z.enum(['ADDENDUM_EFFECT', 'SUSPENSION', 'TERMINATION']),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: nullish(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
      addendumIndex: nullish(z.union([z.literal(1), z.literal(2)])),
      quote: z.string().min(1),
    }),
  ),
});

/** Parses and validates the model's JSON text. Anything that does not fit the schema is an unusable answer. */
export function parseAiOutput(rawText: string): ProposedEvent[] {
  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new AiInvalidOutputError('not valid JSON');
  }
  const parsed = aiOutputSchema.safeParse(json);
  if (!parsed.success) throw new AiInvalidOutputError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return parsed.data.events;
}
