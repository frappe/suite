#!/usr/bin/env bash
set -euo pipefail

# Snapshot the freshly installed site before any tests seed or change its data.
template=sites/test_site
snapshot="$RUNNER_TEMP/fresh-suite-site.sql"
trap 'rm -f "$snapshot"' EXIT
export MYSQL_PWD=root
client=(--host=127.0.0.1 --port=3306 --user=root)
mariadb-dump "${client[@]}" --single-transaction --hex-blob "$(jq -er .db_name "$template/site_config.json")" > "$snapshot"

for site in "$@"; do
  case "$site" in
    test_site_peer) database=suitepeer ;;
    test_site_third) database=suitethird ;;
    rehearsal_site) database=suiterehearsal ;;
    *) exit 2 ;;
  esac
  mariadb "${client[@]}" <<SQL
CREATE DATABASE \`$database\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER '$database'@'%' IDENTIFIED BY 'suite-ci';
GRANT ALL ON \`$database\`.* TO '$database'@'%';
SQL
  mariadb "${client[@]}" "$database" < "$snapshot"
  cp -a "$template" "sites/$site"
  jq --arg db "$database" '. + {db_name: $db, db_user: $db, db_password: "suite-ci"}' \
    "$template/site_config.json" > "sites/$site/site_config.json"
done
