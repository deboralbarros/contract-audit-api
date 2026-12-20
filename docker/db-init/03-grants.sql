-- Application: read-only on src; audit schema is owned by audit_owner (Prisma migrations).
CREATE SCHEMA audit AUTHORIZATION audit_owner;

REVOKE ALL ON SCHEMA src FROM PUBLIC;
GRANT USAGE ON SCHEMA src TO app_user, audit_owner;
GRANT SELECT ON ALL TABLES IN SCHEMA src TO app_user, audit_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA src GRANT SELECT ON TABLES TO app_user, audit_owner;

-- Data loading into src happens only here, as the superuser, at init time.
GRANT USAGE ON SCHEMA audit TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE audit_owner IN SCHEMA audit
  GRANT SELECT, INSERT, UPDATE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE audit_owner IN SCHEMA audit
  GRANT USAGE, SELECT ON SEQUENCES TO app_user;
