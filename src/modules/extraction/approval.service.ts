import { Injectable, Logger } from '@nestjs/common';
import { conflict, notFound } from '../../common/errors';
import { PrismaClient } from '../../infra/prisma/prisma.service';
import { fromIso } from '../../infra/prisma/convert';
import { IngestionService } from '../ingestion/ingestion.service';
import { DomainError } from '../../common/errors';

export interface DecisionResult {
  id: string;
  status: 'APPROVED' | 'REJECTED';
  version: number;
  /** false if the contract recalculation could not run right now; it happens on the next ingestion. */
  recalculated: boolean;
}

/**
 * Human approval of AI proposals. Optimistic locking: the caller states the version it saw, and the update only
 * applies if the row is still PENDING_REVIEW at that version. N parallel calls: one wins, the others get 409.
 */
@Injectable()
export class ApprovalService {
  private readonly log = new Logger(ApprovalService.name);

  constructor(private readonly prisma: PrismaClient, private readonly ingestion: IngestionService) {}

  async approve(id: bigint, expectedVersion: number, actor: string): Promise<DecisionResult> {
    const contractCode = await this.prisma.$transaction(async (tx) => {
      const won = await tx.extraction.updateMany({
        where: { id, version: expectedVersion, status: 'PENDING_REVIEW' },
        data: { status: 'APPROVED', version: { increment: 1 }, decidedBy: actor, decidedAt: new Date(), updatedAt: new Date() },
      });
      if (won.count === 0) throw await this.whyNot(tx, id, expectedVersion);
      const ex = await tx.extraction.findUniqueOrThrow({ where: { id }, include: { document: true } });
      const events = ex.proposedEvents as { idx: number; type: string; startDate: string; endDate: string | null; addendumIndex: number | null; quote: string }[];
      for (const e of events) {
        await tx.approvedEvent.create({
          data: {
            contractCode: ex.document.contractCode, extractionId: id, idx: e.idx, type: e.type, startDate: fromIso(e.startDate) as Date,
            endDate: fromIso(e.endDate), addendumIndex: e.addendumIndex, quote: e.quote, sourceRef: `ged:${ex.document.sourceId}`, approvedBy: actor,
          },
        });
      }
      await tx.auditLog.create({
        data: { actor, action: 'EXTRACTION_APPROVED', entityType: 'EXTRACTION', entityId: id.toString(), before: { status: 'PENDING_REVIEW', version: expectedVersion }, after: { status: 'APPROVED', events: events.length } },
      });
      return ex.document.contractCode;
    });
    return { id: id.toString(), status: 'APPROVED', version: expectedVersion + 1, recalculated: await this.recalculate(contractCode) };
  }

  async reject(id: bigint, expectedVersion: number, actor: string, reason: string): Promise<DecisionResult> {
    await this.prisma.$transaction(async (tx) => {
      const won = await tx.extraction.updateMany({
        where: { id, version: expectedVersion, status: 'PENDING_REVIEW' },
        data: { status: 'REJECTED', version: { increment: 1 }, decidedBy: actor, decidedAt: new Date(), rejectReason: reason, updatedAt: new Date() },
      });
      if (won.count === 0) throw await this.whyNot(tx, id, expectedVersion);
      await tx.auditLog.create({
        data: { actor, action: 'EXTRACTION_REJECTED', entityType: 'EXTRACTION', entityId: id.toString(), before: { status: 'PENDING_REVIEW', version: expectedVersion }, after: { status: 'REJECTED', reason } },
      });
    });
    return { id: id.toString(), status: 'REJECTED', version: expectedVersion + 1, recalculated: false };
  }

  private async whyNot(tx: Pick<PrismaClient, 'extraction'>, id: bigint, expectedVersion: number): Promise<DomainError> {
    const row = await tx.extraction.findUnique({ where: { id }, select: { status: true, version: true } });
    if (!row) return notFound('EXTRACTION_NOT_FOUND', { id: id.toString() });
    return conflict({ expectedVersion, currentVersion: row.version, currentStatus: row.status });
  }

  /** Recalculates the contract with the new approved events. Approval stands even if this fails: the next ingestion picks it up. */
  private async recalculate(contractCode: string): Promise<boolean> {
    try {
      await this.ingestion.ingestContract(contractCode);
      return true;
    } catch (err) {
      this.log.error(`recalculation after approval failed for ${contractCode}: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }
}
