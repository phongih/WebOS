#!/usr/bin/env bash
# Records the exchanges of both adapters with the local WordPress into fixtures/ (replayed by the tests).
set -Eeuo pipefail
cd "$(dirname "$0")/../../packages/cli"; out=../../fixtures/wordpress-7.2; url=http://127.0.0.1:8091/
x() { npx tsx src/main.ts extract "$url" --allow-private --delay 0 "$@"; }
x --adapter crawler --out /tmp/webos-crawl.json --record $out/crawler.recording.json
x --adapter wordpress --out /tmp/webos-wp-anon.json --record $out/wordpress-anonymous.recording.json
WEBOS_WP_BASIC="$(cat ../../dev/.runtime/wordpress/app-password)" x --adapter wordpress --out /tmp/webos-wp-auth.json --record $out/wordpress-authorized.recording.json
npx tsx src/main.ts compare /tmp/webos-crawl.json /tmp/webos-wp-auth.json --mode adapters
