#!/usr/bin/env bash
# Everything on this machine, loopback only: PostgreSQL, migrations, seed, API :8795, web :5180. Ctrl-C stops API and web.
set -Eeuo pipefail
cd "$(dirname "$0")/.."; dev/postgres.sh start >/dev/null
pg=127.0.0.1:54329; su="psql -qX -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 54329 -U postgres"
$su -tc "select 1 from pg_roles where rolname='webos_app'" | grep -q 1 || $su -c "create role webos_app nologin"
$su -tc "select 1 from pg_roles where rolname='webos_dev'" | grep -q 1 || $su -c "create role webos_dev login password 'webos-dev-only' in role webos_app"
$su -tc "select 1 from pg_database where datname='webos_dev'" | grep -q 1 || $su -c "create database webos_dev"
pnpm --silent --filter @webos/api build 2>/dev/null; pnpm --silent --filter @webos/web build >/dev/null
export DATABASE_URL_MIGRATE="postgres://postgres@$pg/webos_dev"
(cd services/api && node dist/migrate.mjs "$PWD/migrations" && node dist/seed.mjs)
trap 'kill 0' EXIT
DATABASE_URL="postgres://webos_dev:webos-dev-only@$pg/webos_dev" WEBOS_DEV_LOGIN=1 WEBOS_SESSION_SECRET="$(openssl rand -hex 32)" \
  WEBOS_ALLOW_PRIVATE_TARGETS="${WEBOS_ALLOW_PRIVATE_TARGETS:-0}" WEBOS_CRAWL_DELAY_MS="${WEBOS_CRAWL_DELAY_MS:-200}" node services/api/dist/main.mjs &
pnpm --silent --filter @webos/web exec vite preview &
wait
