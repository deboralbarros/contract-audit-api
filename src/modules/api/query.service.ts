import { Injectable } from '@nestjs/common';
import { ContractInput, TimelineEvent } from '../../core/types';
import { IsoDate } from '../../core/dates/br-date';
import { RuleEngine } from '../../core/rules/engine';
import { resolveStateAt } from '../../core/timeline/state';
import { notFound } from '../../common/errors';
import { EVENT_TYPE_LABELS, FINDING_LABELS, ORIGIN_LABELS, REVIEW_LABELS, SEVERITY_LABELS, STATUS_LABELS, SUBJECT_LABELS } from '../../i18n/messages.pt-BR';
import { fromIso, toIso } from '../../infra/prisma/convert';
import { PrismaClient } from '../../infra/prisma/prisma.service';

const label = (map: Record<string, string>, code: string) => map[code] ?? code;
const big = (v: bigint | null) => (v === null ? null : Number(v));

@Injectable()
export class QueryService {
  constructor(private readonly prisma: PrismaClient, private readonly engine: RuleEngine, private readonly today: IsoDate) {}

  async listContracts(category?: string) {
    const rows = await this.prisma.contract.findMany({
      where: category ? { category } : {},
      orderBy: { code: 'asc' },
      include: {
        exceptions: { where: { active: true, status: 'PENDING' }, select: { id: true } },
        reviews: { where: { active: true, status: 'OPEN' }, select: { id: true } },
      },
    });
    return rows.map((c) => ({
      code: c.code, category: c.category, region: c.regional, ceilingCents: Number(c.ceilingCents),
      openExceptions: c.exceptions.length, openManualReviews: c.reviews.length,
    }));
  }

  private async contractOrThrow(code: string) {
    const c = await this.prisma.contract.findUnique({ where: { code } });
    if (!c) throw notFound('CONTRACT_NOT_FOUND', { code });
    return c;
  }

  async getContract(code: string) {
    const c = await this.contractOrThrow(code);
    const [openExceptions, openReviews, pendingExtractions] = await Promise.all([
      this.prisma.auditException.count({ where: { contractCode: code, active: true, status: 'PENDING' } }),
      this.prisma.manualReviewItem.count({ where: { contractCode: code, active: true, status: 'OPEN' } }),
      this.prisma.extraction.count({ where: { document: { contractCode: code }, status: 'PENDING_REVIEW' } }),
    ]);
    return {
      code: c.code, category: c.category, region: c.regional,
      startDate: toIso(c.startDate), originalEndDate: toIso(c.originalEndDate), extensionEndDate: toIso(c.extensionEndDate),
      ceilingCents: Number(c.ceilingCents), addendum1Cents: big(c.addendum1Cents), addendum2Cents: big(c.addendum2Cents),
      declaredInitialBalanceCents: big(c.declaredInitialBalanceCents), lastIngestedAt: c.lastIngestedAt.toISOString(),
      openExceptions, openManualReviews: openReviews, extractionsPendingReview: pendingExtractions,
    };
  }

  async timeline(code: string) {
    await this.contractOrThrow(code);
    const events = await this.prisma.contractEvent.findMany({
      where: { contractCode: code, supersededAt: null }, orderBy: [{ effectiveDate: 'asc' }, { id: 'asc' }],
    });
    return events.map((e) => ({
      type: e.type, typeLabel: label(EVENT_TYPE_LABELS, e.type), startDate: toIso(e.effectiveDate), endDate: toIso(e.endDate),
      amountCents: big(e.amountCents), addendumIndex: e.addendumIndex, origin: e.origin, originLabel: label(ORIGIN_LABELS, e.origin),
      source: e.sourceRef, quote: e.quote, needsReview: e.needsReview,
    }));
  }

  /**
   * State on a given EXECUTION date (not the invoice date), resolved by the pure core from the CONSOLIDATED tables
   * (audit.contract + current audit.contract_event), so it always agrees with /timeline and /balance.
   */
  async state(code: string, executionDate: IsoDate) {
    const c = await this.contractOrThrow(code);
    const rows = await this.prisma.contractEvent.findMany({ where: { contractCode: code, supersededAt: null }, orderBy: [{ effectiveDate: 'asc' }, { id: 'asc' }] });
    const contract: ContractInput = {
      code: c.code, category: c.category, regional: c.regional, startDate: toIso(c.startDate), originalEndDate: toIso(c.originalEndDate),
      extensionEndDate: toIso(c.extensionEndDate), ceilingCents: Number(c.ceilingCents), addendum1Cents: big(c.addendum1Cents),
      addendum2Cents: big(c.addendum2Cents), declaredInitialBalanceCents: big(c.declaredInitialBalanceCents), legalNotes: c.legalNotes,
    };
    const events: TimelineEvent[] = rows.map((e) => ({
      type: e.type as TimelineEvent['type'], effectiveDate: toIso(e.effectiveDate) as IsoDate, endDate: toIso(e.endDate), amountCents: big(e.amountCents),
      addendumIndex: e.addendumIndex as 1 | 2 | null, origin: e.origin as TimelineEvent['origin'], sourceRef: e.sourceRef, quote: e.quote, needsReview: e.needsReview,
    }));
    const s = resolveStateAt(contract, events, executionDate);
    return { ...s, statusLabel: label(STATUS_LABELS, s.status), ceilingCents: Number(s.ceilingCents) };
  }

  async balance(code: string) {
    const c = await this.contractOrThrow(code);
    const entries = await this.prisma.ledgerEntry.findMany({ where: { contractCode: code }, orderBy: { seq: 'asc' } });
    const last = entries[entries.length - 1];
    const exception = await this.prisma.auditException.findFirst({ where: { contractCode: code, code: { in: ['BALANCE_EXCEEDED', 'EXTENSION_WITHOUT_FUNDS'] }, active: true } });
    return {
      contract: code,
      ceilingCents: last ? Number(last.ceilingCents) : Number(c.ceilingCents),
      consumedCents: last ? Number(last.cumulativeConsumedCents) : 0,
      balanceCents: last ? Number(last.balanceCents) : Number(c.ceilingCents),
      exceeded: !!last?.overrun,
      exceptionId: exception ? exception.id.toString() : null,
      entries: entries.map((e) => ({
        seq: e.seq, date: toIso(e.date), invoiceId: e.invoiceSourceId, signedCents: Number(e.signedCents),
        consumedCents: Number(e.cumulativeConsumedCents), ceilingCents: Number(e.ceilingCents), balanceCents: Number(e.balanceCents), overrun: e.overrun,
      })),
    };
  }

  async exceptions(filter: { contract?: string; status?: string; code?: string }) {
    const rows = await this.prisma.auditException.findMany({
      where: {
        active: true,
        ...(filter.contract ? { contractCode: filter.contract } : {}),
        ...(filter.status ? { status: filter.status as 'PENDING' | 'CONFIRMED' | 'DISMISSED' } : {}),
        ...(filter.code ? { code: filter.code } : {}),
      },
      orderBy: [{ contractCode: 'asc' }, { id: 'asc' }], include: { decision: true },
    });
    return rows.map((e) => ({
      id: e.id.toString(), contract: e.contractCode, code: e.code, description: label(FINDING_LABELS, e.code),
      severity: e.severity, severityLabel: label(SEVERITY_LABELS, e.severity), ruleId: e.ruleId,
      subjectType: e.subjectType, subjectLabel: label(SUBJECT_LABELS, e.subjectType), subjectId: e.subjectId,
      impactCents: big(e.impactCents), evidence: e.evidence, status: e.status, version: e.version,
      decision: e.decision ? { decision: e.decision.decision, reason: e.decision.reason, decidedBy: e.decision.decidedBy, decidedAt: e.decision.decidedAt.toISOString() } : null,
    }));
  }

  async manualReview(contract?: string) {
    const rows = await this.prisma.manualReviewItem.findMany({
      where: { active: true, status: 'OPEN', ...(contract ? { contractCode: contract } : {}) }, orderBy: [{ contractCode: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id.toString(), contract: r.contractCode, code: r.code, description: label(REVIEW_LABELS, r.code), source: r.source, excerpt: r.excerpt, rawDates: r.rawDates,
    }));
  }

  async extractions(filter: { contract?: string; status?: string }) {
    const rows = await this.prisma.extraction.findMany({
      where: {
        ...(filter.status ? { status: filter.status as 'PENDING_REVIEW' } : {}),
        ...(filter.contract ? { document: { contractCode: filter.contract } } : {}),
      },
      orderBy: { id: 'asc' }, include: { document: true },
    });
    return rows.map((x) => this.extractionView(x));
  }

  async extraction(id: bigint) {
    const x = await this.prisma.extraction.findUnique({ where: { id }, include: { document: true } });
    if (!x) throw notFound('EXTRACTION_NOT_FOUND', { id: id.toString() });
    return this.extractionView(x);
  }

  private extractionView(x: Awaited<ReturnType<PrismaClient['extraction']['findMany']>>[number] & { document: { contractCode: string; sourceId: number; fileName: string } }) {
    return {
      id: x.id.toString(), contract: x.document.contractCode, documentId: x.document.sourceId, fileName: x.document.fileName,
      status: x.status, version: x.version, model: x.model, promptVersion: x.promptVersion,
      proposedEvents: x.proposedEvents, discardedFields: x.discardedFields,
      inputTokens: x.inputTokens, outputTokens: x.outputTokens, estimatedCostUsd: x.estimatedCostUsd === null ? null : Number(x.estimatedCostUsd),
      attempts: x.attempts, failureReason: x.failureReason, decidedBy: x.decidedBy, rejectReason: x.rejectReason,
    };
  }
}

export { fromIso };
