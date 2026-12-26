#!/usr/bin/env bash
# A throwaway PostgreSQL 16 for development and tests: loopback, port 54329. usage: dev/postgres.sh start|stop
set -Eeuo pipefail
bin="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"; data=/tmp/webos-pg; port=54329
as() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
case "${1:-start}" in
  start)
    as "$bin/pg_ctl -D $data status" >/dev/null 2>&1 && { echo "already running"; exit 0; }
    [ -f $data/PG_VERSION ] || { install -d -m 700 $([ "$(id -u)" = 0 ] && echo "-o postgres") $data; as "$bin/initdb -D $data -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null"; }
    as "$bin/pg_ctl -D $data -o '-p $port -c listen_addresses=127.0.0.1 -k /tmp' -l $data/log -w start >/dev/null" || true
    echo "WEBOS_TEST_PG_ADMIN_URL=postgres://postgres@127.0.0.1:$port/postgres" ;;
  stop) as "$bin/pg_ctl -D $data -m fast stop" ;;
esac
