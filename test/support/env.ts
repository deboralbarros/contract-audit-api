import { config } from 'dotenv';
import { resolve } from 'path';

config({ path: resolve(__dirname, '../../.env'), quiet: true });

const port = process.env.DB_PORT ?? '5441';
export const TEST_DB = 'contract_audit_test';

/** Test database lives beside the real one, so integration tests never touch the seeded data. */
export const urls = {
  admin: `postgresql://postgres:${process.env.POSTGRES_PASSWORD}@localhost:${port}/postgres`,
  superuser: `postgresql://postgres:${process.env.POSTGRES_PASSWORD}@localhost:${port}/${TEST_DB}`,
  owner: `postgresql://audit_owner:${process.env.POSTGRES_PASSWORD}@localhost:${port}/${TEST_DB}`,
  app: `postgresql://app_user:${process.env.APP_DB_PASSWORD}@localhost:${port}/${TEST_DB}`,
};
