#!/bin/sh
set -eu

: "${MARGINOS_APP_PASSWORD:?MARGINOS_APP_PASSWORD must be set}"
: "${MARGINOS_MIGRATOR_PASSWORD:?MARGINOS_MIGRATOR_PASSWORD must be set}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set=app_password="$MARGINOS_APP_PASSWORD" \
  --set=migrator_password="$MARGINOS_MIGRATOR_PASSWORD" <<'SQL'
SELECT format(
  'CREATE ROLE marginos_migrator LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
  :'migrator_password'
) WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='marginos_migrator')
\gexec

SELECT format(
  'CREATE ROLE marginos_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
  :'app_password'
) WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='marginos_app')
\gexec

GRANT CONNECT ON DATABASE marginos TO marginos_app, marginos_migrator;
GRANT USAGE, CREATE ON SCHEMA public TO marginos_migrator;
GRANT USAGE ON SCHEMA public TO marginos_app;
ALTER DEFAULT PRIVILEGES FOR ROLE marginos_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO marginos_app;
ALTER DEFAULT PRIVILEGES FOR ROLE marginos_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO marginos_app;
SQL
