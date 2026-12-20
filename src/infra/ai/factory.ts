import { AppConfig } from '../config/config';
import { GeminiClient } from './gemini-client';
import { MockGeminiClient } from './mock-gemini-client';
import { RealGeminiClient } from './real-gemini-client';

/** GEMINI_MODE=mock|real decides the backend; the rest of the system cannot tell them apart. */
export function createGeminiClient(c: AppConfig): GeminiClient {
  if (c.GEMINI_MODE === 'real') {
    return new RealGeminiClient({
      apiKey: c.GEMINI_API_KEY as string, model: c.GEMINI_MODEL,
      firstChunkTimeoutMs: c.GEMINI_TIMEOUT_FIRST_CHUNK_MS, totalTimeoutMs: c.GEMINI_TIMEOUT_TOTAL_MS, maxOutputTokens: c.AI_MAX_OUTPUT_TOKENS,
    });
  }
  return new MockGeminiClient({ model: `mock:${c.GEMINI_MODEL}` });
}
