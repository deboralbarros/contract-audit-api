import { NestFactory } from '@nestjs/core';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../../src/app.module';
import { setupDocs } from '../../src/http/docs';
import { loadConfig } from '../../src/infra/config/config';
import { GeminiClient } from '../../src/infra/ai/gemini-client';
import { hashPassword } from '../../src/modules/auth/password';
import { TestDb } from './db';
import { urls } from './env';

export const PASSWORDS = { manager: 'manager-password-1', analyst: 'analyst-password-1' };

export interface TestApi {
  app: INestApplication;
  url: string;
  call(method: string, path: string, opts?: { token?: string; body?: unknown }): Promise<{ status: number; body: any }>;
  login(user: 'manager' | 'analyst'): Promise<string>;
  close(): Promise<void>;
}

export async function startApi(db: TestDb, overrides: { gemini?: GeminiClient; nowSeconds?: () => number } = {}): Promise<TestApi> {
  await db.admin.query(
    `INSERT INTO audit.api_user (username, password_hash, role) VALUES ('manager', $1, 'MANAGER'), ('analyst', $2, 'ANALYST') ON CONFLICT DO NOTHING`,
    [hashPassword(PASSWORDS.manager), hashPassword(PASSWORDS.analyst)],
  );
  const config = loadConfig({ DATABASE_URL: urls.app, AUDIT_TODAY: '2026-12-19', JWT_SECRET: 'test-secret-test-secret', AI_RETRY_BASE_DELAY_MS: '0' });
  const app = await NestFactory.create(AppModule.register(config, overrides), { logger: false });
  setupDocs(app);
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const call: TestApi['call'] = async (method, path, opts = {}) => {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const login = async (user: 'manager' | 'analyst') => (await call('POST', '/auth/login', { body: { username: user, password: PASSWORDS[user] } })).body.token as string;
  return { app, url, call, login, close: () => app.close() };
}
