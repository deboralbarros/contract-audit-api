import { AiHttpError, AiNetworkError, AiTimeoutError, AiInvalidOutputError } from './errors';
import { ExtractionResult, GeminiClient } from './gemini-client';
import { parseAiOutput } from './output-schema';
import { buildUserPrompt, RESPONSE_SCHEMA, SYSTEM_PROMPT } from './prompt';

export interface RealClientOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  firstChunkTimeoutMs: number;
  totalTimeoutMs: number;
  maxOutputTokens?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Gemini over plain `fetch` (no SDK), streaming (SSE) so the first-chunk timeout can be told apart from the
 * total timeout. The key travels only in the `x-goog-api-key` header: never in a URL, a log or an error message.
 */
export class RealGeminiClient implements GeminiClient {
  readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly base: string;

  constructor(private readonly o: RealClientOptions) {
    this.model = o.model;
    this.fetchImpl = o.fetchImpl ?? fetch;
    this.base = o.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta';
  }

  async extract(documentText: string): Promise<ExtractionResult> {
    const ctrl = new AbortController();
    let timedOut: 'first_chunk' | 'total' | null = null;
    const firstChunk = setTimeout(() => { timedOut = 'first_chunk'; ctrl.abort(); }, this.o.firstChunkTimeoutMs);
    const total = setTimeout(() => { timedOut = 'total'; ctrl.abort(); }, this.o.totalTimeoutMs);
    try {
      const res = await this.fetchImpl(`${this.base}/models/${this.model}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'x-goog-api-key': this.o.apiKey, 'content-type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: buildUserPrompt(documentText) }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
            maxOutputTokens: this.o.maxOutputTokens ?? 2048,
          },
        }),
      });
      if (!res.ok) throw new AiHttpError(res.status, this.redact((await res.text()).slice(0, 300)));
      if (!res.body) throw new AiInvalidOutputError('empty body');

      let text = '';
      let usage = { inputTokens: 0, outputTokens: 0 };
      let buffer = '';
      let gotFirst = false;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (value && !gotFirst) { gotFirst = true; clearTimeout(firstChunk); }
        if (value) buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = done ? '' : lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          let chunk: { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } };
          try { chunk = JSON.parse(payload); } catch { throw new AiInvalidOutputError('malformed stream chunk'); }
          for (const part of chunk.candidates?.[0]?.content?.parts ?? []) text += part.text ?? '';
          if (chunk.usageMetadata) {
            usage = {
              inputTokens: chunk.usageMetadata.promptTokenCount ?? usage.inputTokens,
              outputTokens: (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0),
            };
          }
        }
        if (done) break;
      }
      if (!text.trim()) throw new AiInvalidOutputError('empty answer');
      return { events: parseAiOutput(text), usage, model: this.model };
    } catch (err) {
      if (timedOut) throw new AiTimeoutError(timedOut);
      if (err instanceof AiHttpError || err instanceof AiInvalidOutputError) throw err;
      throw new AiNetworkError(this.redact(err instanceof Error ? err.message : String(err)));
    } finally {
      clearTimeout(firstChunk);
      clearTimeout(total);
    }
  }

  private redact(s: string): string {
    return s.split(this.o.apiKey).join('[REDACTED]');
  }
}
