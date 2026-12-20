import 'reflect-metadata';
import { RuleEngine } from '../core/rules/engine';
import { defaultRegistry } from '../core/rules/registry';
import { loadConfig } from '../infra/config/config';
import { createPrisma } from '../infra/prisma/prisma.service';
import { IngestionService } from '../modules/ingestion/ingestion.service';

/** One-shot ingestion, used by the compose "init" service (and runnable by hand: `npm run ingest`). */
async function main(): Promise<void> {
  const config = loadConfig();
  const prisma = createPrisma(config.DATABASE_URL);
  try {
    const summary = await new IngestionService(prisma, new RuleEngine(defaultRegistry()), config.AUDIT_TODAY).runAll('cli:init');
    console.log(JSON.stringify({ event: 'ingestion.finished', ...summary }));
    if (summary.failed.length > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
