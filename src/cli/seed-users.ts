import { loadConfig } from '../infra/config/config';
import { createPrisma } from '../infra/prisma/prisma.service';
import { hashPassword } from '../modules/auth/password';

/**
 * Creates the two demo users (idempotent: an existing user is left untouched). Passwords come from the
 * environment (DEMO_MANAGER_PASSWORD / DEMO_ANALYST_PASSWORD); they are stored only as scrypt hashes.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const prisma = createPrisma(config.DATABASE_URL);
  try {
    const users = [
      { username: 'manager', role: 'MANAGER' as const, password: process.env.DEMO_MANAGER_PASSWORD },
      { username: 'analyst', role: 'ANALYST' as const, password: process.env.DEMO_ANALYST_PASSWORD },
    ];
    for (const u of users) {
      if (!u.password || u.password.length < 8) throw new Error(`DEMO_${u.role}_PASSWORD must be set (8+ characters)`);
      const exists = await prisma.apiUser.findUnique({ where: { username: u.username } });
      if (!exists) await prisma.apiUser.create({ data: { username: u.username, role: u.role, passwordHash: hashPassword(u.password) } });
      console.log(JSON.stringify({ event: 'user.ready', username: u.username, role: u.role, created: !exists }));
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
