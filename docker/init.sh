#!/bin/sh
# One-shot initialization: migrations (as the schema owner), then the first ingestion (as the read-only app role).
set -e

echo "[init] applying migrations as audit_owner"
# The "src" schema already exists (created and loaded by the database init scripts), so mark the guarded
# mirror migration as applied on the first run. Later runs: it is already recorded and this is ignored.
npx prisma migrate resolve --applied 0000_src_mirror >/dev/null 2>&1 || true
npx prisma migrate deploy

echo "[init] ingesting source data as app_user"
node dist/src/cli/ingest.js
echo "[init] creating demo users"
node dist/src/cli/seed-users.js
echo "[init] done"
