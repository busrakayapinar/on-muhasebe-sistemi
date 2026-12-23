#!/bin/sh
# Entegrasyon testlerinin ayrı veritabanını sıfırdan kurar (`pnpm db:test:reset`).
# Geliştirme veritabanına dokunmaz; ad bilerek sabittir.
set -eu

psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d postgres <<'SQL'
DROP DATABASE IF EXISTS on_muhasebe_test WITH (FORCE);
CREATE DATABASE on_muhasebe_test;
REVOKE ALL ON DATABASE on_muhasebe_test FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE on_muhasebe_test TO app_migrator;
GRANT CONNECT ON DATABASE on_muhasebe_test TO app_user;
\connect on_muhasebe_test
ALTER SCHEMA public OWNER TO app_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_user;
SQL
