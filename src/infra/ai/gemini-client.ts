import { ProposedEvent } from '../../core/legal-text/verify-proposal';

export interface ExtractionUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ExtractionResult {
  events: ProposedEvent[];
  usage: ExtractionUsage;
  model: string;
}

/** Everything the extraction pipeline needs from an AI backend. Real and mock implement the same contract. */
export interface GeminiClient {
  readonly model: string;
  extract(documentText: string): Promise<ExtractionResult>;
}
