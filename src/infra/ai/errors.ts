/** AI failures. `recoverable` decides whether a retry makes sense; nothing here ever blocks deterministic ingestion. */
export class AiError extends Error {
  constructor(message: string, public readonly code: string, public readonly recoverable: boolean) {
    super(message);
    this.name = new.target.name;
  }
}
export class AiTimeoutError extends AiError {
  constructor(public readonly phase: 'first_chunk' | 'total') {
    super(`Gemini timeout (${phase})`, `TIMEOUT_${phase.toUpperCase()}`, true);
  }
}
export class AiHttpError extends AiError {
  constructor(public readonly status: number, detail: string) {
    // 408, 429 and 5xx are transient; other 4xx (bad key, bad request, unknown model) will not fix themselves.
    super(`Gemini HTTP ${status}: ${detail}`, `HTTP_${status}`, status === 408 || status === 429 || status >= 500);
  }
}
export class AiNetworkError extends AiError {
  constructor(detail: string) {
    super(`Gemini network error: ${detail}`, 'NETWORK', true);
  }
}
export class AiInvalidOutputError extends AiError {
  constructor(detail: string) {
    super(`Gemini returned an unusable answer: ${detail}`, 'INVALID_OUTPUT', false);
  }
}
export class AiCircuitOpenError extends AiError {
  constructor() {
    super('AI circuit breaker is open', 'CIRCUIT_OPEN', false);
  }
}
