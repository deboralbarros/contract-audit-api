import { Injectable, Logger } from '@nestjs/common';
import { auditContract } from '../../core/audit/audit-contract';
import { RuleEngine } from '../../core/rules/engine';
import { PrismaClient } from '../../infra/prisma/prisma.service';
import { persistAudit } from './persist';
import { bundleHash, listSourceContractCodes, readBundle } from './source-reader';

export type ContractOutcome = 'PROCESSED' | 'SKIPPED_UNCHANGED' | 'NOT_FOUND';

export interface IngestionSummary {
  runId: string;
  processed: number;
  skipped: number;
  failed: { code: string; error: string }[];
  /** Source rows pointing to contracts that do not exist in tb_contratos_mestre (no formal FK in the source). */
  orphanSourceRows: Record<string, string[]>;
}

@Injectable()
export class IngestionService {
  private readonly log = new Logger(IngestionService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly engine: RuleEngine,
    private readonly today: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Ingests one contract in a single transaction guarded by a transaction-level advisory lock, so
   * concurrent ingestions of the same contract serialize and the second one finds nothing to do.
   */
  async ingestContract(code: string): Promise<ContractOutcome> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'contract:' + code}, 0))`;
        const bundle = await readBundle(tx, code);
        if (!bundle) return 'NOT_FOUND';
        const hash = bundleHash(bundle, this.today);
        const existing = await tx.contract.findUnique({ where: { code }, select: { sourceHash: true } });
        if (existing?.sourceHash === hash) return 'SKIPPED_UNCHANGED';
        const result = auditContract(bundle, this.engine, this.today);
        await persistAudit(tx, bundle, result, hash, this.now());
        this.afterPersist(code);
        await tx.auditLog.create({
          data: { actor: 'system:ingestion', action: 'CONTRACT_INGESTED', entityType: 'CONTRACT', entityId: code, after: { sourceHash: hash } },
        });
        return 'PROCESSED';
      },
      { timeout: 60_000, maxWait: 30_000 },
    );
  }

  /** Test seam: runs inside the transaction after all writes, so a throw here must roll everything back. */
  protected afterPersist(_code: string): void {}

  /** Ingests every source contract. A failing contract is recorded and does not stop the others. */
  async runAll(triggeredBy: string): Promise<IngestionSummary> {
    const run = await this.prisma.ingestionRun.create({ data: { status: 'RUNNING', triggeredBy } });
    const codes = await listSourceContractCodes(this.prisma);
    const summary: IngestionSummary = { runId: run.id.toString(), processed: 0, skipped: 0, failed: [], orphanSourceRows: await this.findOrphans(codes) };
    for (const code of codes) {
      try {
        const outcome = await this.ingestContract(code);
        if (outcome === 'PROCESSED') summary.processed++;
        else summary.skipped++;
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        this.log.error(`ingestion failed for ${code}: ${error}`);
        summary.failed.push({ code, error });
      }
    }
    await this.prisma.ingestionRun.update({
      where: { id: run.id },
      data: {
        status: summary.failed.length ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED', finishedAt: this.now(),
        contractsTotal: codes.length, contractsProcessed: summary.processed, contractsSkipped: summary.skipped,
        contractsFailed: summary.failed.length, details: JSON.parse(JSON.stringify({ failed: summary.failed, orphanSourceRows: summary.orphanSourceRows })),
      },
    });
    return summary;
  }

  private async findOrphans(known: string[]): Promise<Record<string, string[]>> {
    const set = new Set(known);
    const pick = (rows: { cd_contrato: string }[]) => [...new Set(rows.map((r) => r.cd_contrato))].filter((c) => !set.has(c)).sort();
    const sel = { select: { cd_contrato: true }, distinct: ['cd_contrato' as const] };
    const out: Record<string, string[]> = {
      tb_itens_lpu_origem: pick(await this.prisma.tb_itens_lpu_origem.findMany(sel)),
      tb_medicoes_campo: pick(await this.prisma.tb_medicoes_campo.findMany(sel)),
      tb_faturas_sap: pick(await this.prisma.tb_faturas_sap.findMany(sel)),
      tb_anexos_ged: pick(await this.prisma.tb_anexos_ged.findMany(sel)),
    };
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v.length > 0));
  }
}
