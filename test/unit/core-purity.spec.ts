import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('core stays pure', () => {
  const all = files(join(__dirname, '../../src/core'));
  it('has files to check', () => expect(all.length).toBeGreaterThan(5));
  it.each(all.map((f) => [f.split('src/core/')[1], f]))('%s has no framework, db, io or clock access', (_n, f) => {
    const src = readFileSync(f, 'utf8');
    expect(src).not.toMatch(/from\s+['"](@nestjs|@prisma|prisma|fs|path|http|https|child_process)/);
    expect(src).not.toMatch(/Date\.now\s*\(/);
    expect(src).not.toMatch(/new Date\s*\(\s*\)/);
    expect(src).not.toMatch(/process\.env/);
    expect(src).not.toMatch(/Math\.random/);
  });
});
