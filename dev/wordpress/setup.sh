#!/usr/bin/env bash
# A real, throwaway WordPress with synthetic content, for recording adapter evidence.
# Needs: git, php 8 with pdo_sqlite and gd. Serves http://127.0.0.1:8091 (loopback only).
set -Eeuo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; run="$here/../.runtime/wordpress"
if [ ! -f "$run/site/wp-load.php" ]; then
  mkdir -p "$run"
  git -c advice.detachedHead=false clone -q --depth 1 -b 7.2 https://github.com/WordPress/WordPress "$run/site"
  git -c advice.detachedHead=false clone -q --depth 1 -b v3.2.1 https://github.com/WordPress/sqlite-database-integration "$run/sqlite"
fi
s="$run/site"
rm -rf "$s/wp-content/plugins/sqlite-database-integration" "$s/wp-content/database" "$s/wp-content/uploads"
cp -rL "$run/sqlite/packages/plugin-sqlite-database-integration" "$s/wp-content/plugins/sqlite-database-integration"
sed -e "s#{SQLITE_IMPLEMENTATION_FOLDER_PATH}#$s/wp-content/plugins/sqlite-database-integration#" \
    -e "s#{SQLITE_PLUGIN}#sqlite-database-integration/load.php#" \
    "$s/wp-content/plugins/sqlite-database-integration/db.copy" > "$s/wp-content/db.php"
cp "$here/wp-config.php" "$s/wp-config.php"
mkdir -p "$s/wp-content/languages"; echo "<?php return [ 'messages' => [] ];" > "$s/wp-content/languages/vi.l10n.php" # makes "vi" selectable
mkdir -p "$s/wp-content/mu-plugins"; cp "$here/mu-plugin.php" "$s/wp-content/mu-plugins/webos-demo.php"
php "$here/install.php" "$s"
php "$here/seed.php" "$s" "$run/app-password"
echo "ready: php -S 127.0.0.1:8091 -t $s $here/router.php"
