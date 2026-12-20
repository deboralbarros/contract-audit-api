import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// The CLI (migrations, db pull) connects as the schema owner; the app itself uses DATABASE_URL (read-only on "src").
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL ?? '' },
});
