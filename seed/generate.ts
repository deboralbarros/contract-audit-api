import { writeFileSync } from 'fs';
import { join } from 'path';
import { seedBundles } from './data';
import { renderSeedSql } from './render';

// Compiled to build/seed/seed/generate.js by `npm run seed:generate`; the target is the repo's docker/db-init.
const target = join(__dirname, '../../../docker/db-init/04-seed-src.sql');
writeFileSync(target, renderSeedSql(seedBundles()));
console.log(`wrote ${target}`);
