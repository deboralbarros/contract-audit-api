import { Injectable } from '@nestjs/common';
import { conflict, notFound } from '../../common/errors';
import { PrismaClient } from '../../infra/prisma/prisma.service';

export type Decision = 'CONFIRM' | 'DISMISS';

/**
 * Human decision on an exception. Optimistic lock: the caller states the version it saw; the update only applies
 * to a PENDING row at that version. N parallel calls: one wins, the others get 409. The UNIQUE on exception_id
 * is the second line of defence.
 */
@Injectable()
export class DecisionService {
  constructor(private readonly prisma: PrismaClient) {}

  async decide(id: bigint, expectedVersion: number, decision: Decision, reason: string, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const won = await tx.auditException.updateMany({
        where: { id, version: expectedVersion, status: 'PENDING' },
        data: { status: decision === 'CONFIRM' ? 'CONFIRMED' : 'DISMISSED', version: { increment: 1 } },
      });
      if (won.count === 0) {
        const row = await tx.auditException.findUnique({ where: { id }, select: { status: true, version: true } });
        if (!row) throw notFound('EXCEPTION_NOT_FOUND', { id: id.toString() });
        throw conflict({ expectedVersion, currentVersion: row.version, currentStatus: row.status });
      }
      await tx.exceptionDecision.create({ data: { exceptionId: id, decision, reason, decidedBy: actor } });
      await tx.auditLog.create({
        data: { actor, action: `EXCEPTION_${decision === 'CONFIRM' ? 'CONFIRMED' : 'DISMISSED'}`, entityType: 'EXCEPTION', entityId: id.toString(), before: { status: 'PENDING', version: expectedVersion }, after: { decision, reason } },
      });
      return { id: id.toString(), status: decision === 'CONFIRM' ? 'CONFIRMED' : 'DISMISSED', version: expectedVersion + 1 };
    });
  }
}
