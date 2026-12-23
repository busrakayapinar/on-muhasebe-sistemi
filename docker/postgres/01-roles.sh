#!/bin/sh
# Yalnızca veri klasörü boşken, ilk kurulumda çalışır (ADR-002 rol ayrımı).
set -eu

psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v db="$POSTGRES_DB" -v migrator_pw="$APP_MIGRATOR_PASSWORD" -v app_pw="$APP_USER_PASSWORD" <<'SQL'
CREATE ROLE app_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'migrator_pw';
CREATE ROLE app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_pw';

REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE :"db" TO app_migrator;
GRANT CONNECT ON DATABASE :"db" TO app_user;

ALTER SCHEMA public OWNER TO app_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_user;
-- Tablo yetkisi varsayılan verilmez; her migration gerekeni açıkça GRANT eder.
SQL
