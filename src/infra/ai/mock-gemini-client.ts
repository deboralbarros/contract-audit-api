import { datesWritten } from '../../core/legal-text/long-form-dates';
import { ProposedEvent } from '../../core/legal-text/verify-proposal';
import { AiHttpError, AiInvalidOutputError, AiTimeoutError } from './errors';
import { ExtractionResult, GeminiClient } from './gemini-client';
import { parseAiOutput } from './output-schema';

export type MockFault = 'timeout_first_chunk' | 'timeout_total' | 'rate_limit' | 'server_error' | 'bad_request' | 'invalid_json' | 'fabricated_quote' | 'wrong_date';

const DATE = String.raw`\d{1,2}\s*[ºo°]?\s+de\s+[A-Za-zÀ-ÿ]+\s+de\s+\d{4}`;
const ADD_RE = new RegExp(String.raw`(?:efeitos?[^.\n]*?)?a partir de\s+(${DATE})`, 'i');
const SUSP_RE = new RegExp(String.raw`suspens[^.\n]*?entre\s+(${DATE})\s+e\s+(${DATE})`, 'i');
const CUT_RE = new RegExp(String.raw`data de corte[^.\n]*?(?:em|:)?\s*(${DATE})`, 'i');

/**
 * Deterministic stand-in for Gemini (GEMINI_MODE=mock): reads the same long-form wordings the real model would.
 * `faults` are consumed one per call, so tests can script timeouts, rate limits, bad JSON and dishonest output.
 */
export class MockGeminiClient implements GeminiClient {
  readonly model: string;
  calls = 0;
  private readonly faults: MockFault[];

  constructor(opts: { model?: string; faults?: MockFault[] } = {}) {
    this.model = opts.model ?? 'mock-gemini';
    this.faults = [...(opts.faults ?? [])];
  }

  async extract(documentText: string): Promise<ExtractionResult> {
    this.calls++;
    const fault = this.faults.shift();
    if (fault === 'timeout_first_chunk') throw new AiTimeoutError('first_chunk');
    if (fault === 'timeout_total') throw new AiTimeoutError('total');
    if (fault === 'rate_limit') throw new AiHttpError(429, 'quota exceeded');
    if (fault === 'server_error') throw new AiHttpError(503, 'unavailable');
    if (fault === 'bad_request') throw new AiHttpError(400, 'invalid request');

    let events = this.read(documentText);
    if (fault === 'fabricated_quote') events = events.map((e) => ({ ...e, quote: `${e.quote} conforme acordado em reunião` }));
    if (fault === 'wrong_date') events = events.map((e) => ({ ...e, startDate: '2030-01-01' }));
    const raw = fault === 'invalid_json' ? '{"events": [' : JSON.stringify({ events });
    const parsed = parseAiOutput(raw); // same validation path as the real client
    return {
      events: parsed,
      usage: { inputTokens: Math.ceil(documentText.length / 4) + 350, outputTokens: Math.ceil(raw.length / 4) },
      model: this.model,
    };
  }

  private read(text: string): ProposedEvent[] {
    const out: ProposedEvent[] = [];
    const idx = /aditivo\s*n[º°o.]*\s*(\d)/i.exec(text);
    const add = ADD_RE.exec(text);
    if (add && idx && (idx[1] === '1' || idx[1] === '2')) {
      const date = datesWritten(add[1])[0];
      if (date) out.push({ type: 'ADDENDUM_EFFECT', startDate: date, endDate: null, addendumIndex: idx[1] === '1' ? 1 : 2, quote: add[0].trim() });
    }
    const sus = SUSP_RE.exec(text);
    if (sus) {
      const [a, b] = [datesWritten(sus[1])[0], datesWritten(sus[2])[0]];
      if (a && b) out.push({ type: 'SUSPENSION', startDate: a, endDate: b, addendumIndex: null, quote: sus[0].trim() });
    }
    const cut = CUT_RE.exec(text);
    if (cut) {
      const d = datesWritten(cut[1])[0];
      if (d) out.push({ type: 'TERMINATION', startDate: d, endDate: null, addendumIndex: null, quote: cut[0].trim() });
    }
    return out;
  }
}

export { AiInvalidOutputError };
