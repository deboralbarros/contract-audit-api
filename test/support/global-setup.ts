import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { Client } from 'pg';
import { TEST_DB, urls } from './env';

const root = join(__dirname, '../..');

async function run(url: string, sql: string[]): Promise<void> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    for (const s of sql) await c.query(s);
  } finally {
    await c.end();
  }
}

/** Builds a fresh test database with the same DDL, roles and migrations as the real one. */
export default async function globalSetup(): Promise<void> {
  await run(urls.admin, [`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`, `CREATE DATABASE ${TEST_DB}`]);
  await run(urls.superuser, [
    readFileSync(join(root, 'docker/db-init/02-src-schema.sql'), 'utf8'),
    readFileSync(join(root, 'docker/db-init/03-grants.sql'), 'utf8'),
  ]);
  const migrations = readdirSync(join(root, 'prisma/migrations'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  // Migrations run as the schema owner, exactly like production, so default privileges apply.
  await run(urls.owner, migrations.map((m) => readFileSync(join(root, 'prisma/migrations', m, 'migration.sql'), 'utf8')));
}
