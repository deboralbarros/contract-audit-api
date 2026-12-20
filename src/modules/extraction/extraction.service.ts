import { Injectable, Logger } from '@nestjs/common';
import { parseLegalText } from '../../core/legal-text/parse-legal-text';
import { Discarded, ProposedEvent, verifyProposals } from '../../core/legal-text/verify-proposal';
import { AiCircuitOpenError, AiError } from '../../infra/ai/errors';
import { GeminiClient } from '../../infra/ai/gemini-client';
import { costUsd, estimateInputTokens, Pricing } from '../../infra/ai/cost';
import { PROMPT_VERSION } from '../../infra/ai/prompt';
import { CircuitBreaker, RetryOptions, withRetry } from '../../infra/ai/resilience';
import { Prisma, PrismaClient } from '../../infra/prisma/prisma.service';
import { sha256 } from '../ingestion/source-reader';

export interface ExtractionLimits {
  maxTokensPerRun: number;
  maxCostUsdPerRun: number;
  maxOutputTokens: number;
}

export interface ExtractionRunSummary {
  considered: number;
  /** Same document, same text, same prompt version, same model: no call made. */
  cached: number;
  proposed: number;
  autoRejected: number;
  failed: number;
  /** Left for the next run because this run's token or cost cap would be exceeded. */
  deferredByBudget: number;
  tokensUsed: number;
  estimatedCostUsd: number;
}

interface Candidate {
  id: bigint;
  sourceId: number;
  contractCode: string;
}

const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v ?? null)) as Prisma.InputJsonValue;
const isUniqueViolation = (e: unknown) => typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002';

/**
 * Incremental AI extraction over GED documents. The AI is a proposer only: nothing here changes any calculation.
 * Output sits in PENDING_REVIEW until a manager approves it; a failure of the AI never touches ingestion.
 */
@Injectable()
export class ExtractionService {
  private readonly log = new Logger(ExtractionService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly client: GeminiClient,
    private readonly breaker: CircuitBreaker,
    private readonly retry: RetryOptions,
    private readonly pricing: Pricing,
    private readonly limits: ExtractionLimits,
  ) {}

  /**
   * Processes documents the deterministic parser flagged as unreadable (UNRECOGNIZED_DATE_TEXT).
   * A document is sent to the AI only if (document, text hash, prompt version, model) has no result yet.
   */
  async run(opts: { contractCode?: string; actor: string }): Promise<ExtractionRunSummary> {
    const summary: ExtractionRunSummary = { considered: 0, cached: 0, proposed: 0, autoRejected: 0, failed: 0, deferredByBudget: 0, tokensUsed: 0, estimatedCostUsd: 0 };
    const docs = await this.prisma.document.findMany({
      where: opts.contractCode ? { contractCode: opts.contractCode } : {},
      orderBy: { id: 'asc' },
      select: { id: true, sourceId: true, contractCode: true, parseReport: true },
    });
    const candidates: Candidate[] = docs
      .filter((d) => ((d.parseReport as { reviews?: { code: string }[] } | null)?.reviews ?? []).some((r) => r.code === 'UNRECOGNIZED_DATE_TEXT'))
      .map((d) => ({ id: d.id, sourceId: d.sourceId, contractCode: d.contractCode }));
    let budgetExhausted = false;

    for (const doc of candidates) {
      summary.considered++;
      const src = await this.prisma.tb_anexos_ged.findUnique({ where: { id_anexo: doc.sourceId }, select: { conteudo_extraido_txt: true } });
      const text = src?.conteudo_extraido_txt ?? '';
      const hash = sha256(text);
      const key = { documentId_contentSha256_promptVersion_model: { documentId: doc.id, contentSha256: hash, promptVersion: PROMPT_VERSION, model: this.client.model } };
      const existing = await this.prisma.extraction.findUnique({ where: key });
      if (existing && existing.status !== 'EXTRACTION_PENDING') { summary.cached++; continue; }

      const base = { documentId: doc.id, contentSha256: hash, promptVersion: PROMPT_VERSION, model: this.client.model };
      const estTokens = estimateInputTokens(text) + this.limits.maxOutputTokens;
      const estCost = costUsd({ inputTokens: estimateInputTokens(text), outputTokens: this.limits.maxOutputTokens }, this.pricing);
      if (budgetExhausted || summary.tokensUsed + estTokens > this.limits.maxTokensPerRun || summary.estimatedCostUsd + estCost > this.limits.maxCostUsdPerRun) {
        budgetExhausted = true; // the rest waits for the next run: nothing is called out of order
        summary.deferredByBudget++;
        await this.markPending(base, existing?.id ?? null, 'RUN_BUDGET_EXCEEDED', 0);
        continue;
      }

      try {
        const result = await withRetry(() => this.breaker.run(() => this.client.extract(text)), this.retry); // breaker counts every attempt; an open breaker is not retried
        const usage = result.usage;
        const cost = costUsd(usage, this.pricing);
        summary.tokensUsed += usage.inputTokens + usage.outputTokens;
        summary.estimatedCostUsd += cost;
        const { accepted, discarded } = verifyProposals(result.events, text, parseLegalText(text).events);
        const proposed = accepted.map((e, idx) => ({ idx, ...e }));
        const status = accepted.length > 0 ? 'PENDING_REVIEW' : 'REJECTED';
        const data = {
          status: status as 'PENDING_REVIEW' | 'REJECTED', proposedEvents: json(proposed), discardedFields: json(discarded),
          inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, estimatedCostUsd: cost, failureReason: null,
          ...(status === 'REJECTED' ? { decidedBy: 'system:validation', decidedAt: new Date(), rejectReason: 'NO_VALID_PROPOSALS' } : {}),
        };
        const attempts = (existing?.attempts ?? 0) + 1;
        const saved = existing
          ? await this.prisma.extraction.update({ where: { id: existing.id }, data: { ...data, attempts, updatedAt: new Date() } })
          : await this.prisma.extraction.create({ data: { ...base, ...data, attempts, updatedAt: new Date() } });
        await this.audit(opts.actor, status === 'PENDING_REVIEW' ? 'EXTRACTION_PROPOSED' : 'EXTRACTION_AUTO_REJECTED', saved.id, { accepted: accepted.length, discarded: discarded.length });
        status === 'PENDING_REVIEW' ? summary.proposed++ : summary.autoRejected++;
      } catch (err) {
        if (isUniqueViolation(err)) { summary.cached++; continue; } // lost a race with a parallel run: the result exists
        if (!(err instanceof AiError)) throw err;
        summary.failed++;
        this.log.warn(`AI extraction failed for document ${doc.sourceId}: ${err.code}`);
        await this.markPending(base, existing?.id ?? null, `${err.code}: ${err.message}`.slice(0, 500), err instanceof AiCircuitOpenError ? 0 : 1);
      }
    }
    return summary;
  }

  /** Keeps the document visible as "extraction pending" so a later run retries it. */
  private async markPending(base: { documentId: bigint; contentSha256: string; promptVersion: string; model: string }, existingId: bigint | null, reason: string, attemptsDelta: number): Promise<void> {
    if (existingId) {
      await this.prisma.extraction.update({ where: { id: existingId }, data: { failureReason: reason, attempts: { increment: attemptsDelta }, updatedAt: new Date() } });
      return;
    }
    try {
      await this.prisma.extraction.create({
        data: { ...base, status: 'EXTRACTION_PENDING', proposedEvents: [], discardedFields: [], failureReason: reason, attempts: attemptsDelta, updatedAt: new Date() },
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }

  private async audit(actor: string, action: string, id: bigint, after: Record<string, unknown>): Promise<void> {
    await this.prisma.auditLog.create({ data: { actor, action, entityType: 'EXTRACTION', entityId: id.toString(), after: json(after) } });
  }
}

export type { ProposedEvent, Discarded };
