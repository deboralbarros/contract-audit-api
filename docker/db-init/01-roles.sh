#!/bin/bash
# Creates roles with passwords taken from the environment (never hardcoded).
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE audit_owner LOGIN PASSWORD '${POSTGRES_PASSWORD}';
CREATE ROLE app_user LOGIN PASSWORD '${APP_DB_PASSWORD}';
CREATE ROLE src_loader NOLOGIN;
GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO audit_owner, app_user;
SQL
