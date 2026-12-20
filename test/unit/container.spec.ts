import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '../..');
const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
const compose = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
const stage = (name: string) => {
  const m = new RegExp(`FROM [^\\n]+ AS ${name}\\n([\\s\\S]*?)(?=\\nFROM |$)`).exec(dockerfile);
  if (!m) throw new Error(`stage ${name} not found`);
  return m[1];
};

describe('container hardening', () => {
  it.each(['init', 'api'])('the %s image runs as the unprivileged node user', (name) => {
    expect(stage(name)).toMatch(/^USER node$/m);
  });
  it('the API image installs production dependencies only and is the default (last) stage', () => {
    expect(stage('prod-deps')).toContain('npm ci --omit=dev');
    expect(stage('api')).toContain('--from=prod-deps');
    expect([...dockerfile.matchAll(/FROM [^\n]+ AS (\w+)/g)].map((m) => m[1]).pop()).toBe('api');
  });
  it('compose builds init and api from their own targets', () => {
    expect(compose).toMatch(/init:\n\s+build:\n\s+context: \.\n\s+target: init/);
    expect(compose).toMatch(/api:\n\s+build:\n\s+context: \.\n\s+target: api/);
  });
  it('files copied into the image are owned by node, so it can read them without root', () => {
    for (const name of ['init', 'api']) for (const line of stage(name).split('\n').filter((l) => l.startsWith('COPY'))) expect(line).toContain('--chown=node:node');
  });
});
