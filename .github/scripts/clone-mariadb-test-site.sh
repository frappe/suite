#!/usr/bin/env bash
set -euo pipefail

# Snapshot or restore the freshly installed site before any tests seed or change its data.
template=sites/test_site
cache_dir="${MARIADB_SITE_CACHE_DIR:-$HOME/.cache/be-mariadb-site}"
snapshot="$RUNNER_TEMP/fresh-suite-site.sql"
export MYSQL_PWD=root
client=(--host=127.0.0.1 --port=3306 --user=root)

if [[ "${SITE_HIT:-}" == "true" && -f "$cache_dir/dump.sql" && -d "$cache_dir/site" ]]; then
  echo "::notice::MariaDB site snapshot HIT — cloning all sites directly from cached SQL dump"
  cp "$cache_dir/dump.sql" "$snapshot"
  rm -rf "$template"
  cp -a "$cache_dir/site" "$template"
  template_db="$(jq -er .db_name "$template/site_config.json")"
  template_user="$(jq -er '.db_user // .db_name' "$template/site_config.json")"
  template_pass="$(jq -er .db_password "$template/site_config.json")"
  restore_template=1
else
  echo "::notice::MariaDB site snapshot MISS — dumping freshly created test_site"
  mariadb-dump "${client[@]}" --single-transaction --hex-blob "$(jq -er .db_name "$template/site_config.json")" > "$snapshot"
  rm -rf "$cache_dir"
  mkdir -p "$cache_dir"
  cp "$snapshot" "$cache_dir/dump.sql"
  cp -a "$template" "$cache_dir/site"
  restore_template=0
fi

trap 'rm -f "$snapshot"' EXIT

pids=()
if [[ "$restore_template" == "1" ]]; then
  (
    mariadb "${client[@]}" <<SQL
DROP DATABASE IF EXISTS \`$template_db\`;
CREATE DATABASE \`$template_db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$template_user'@'%' IDENTIFIED BY '$template_pass';
ALTER USER '$template_user'@'%' IDENTIFIED BY '$template_pass';
GRANT ALL ON \`$template_db\`.* TO '$template_user'@'%';
FLUSH PRIVILEGES;
SQL
    mariadb "${client[@]}" "$template_db" < "$snapshot"
  ) &
  pids+=("$!")
fi

jq '. + {root_login: "root", root_password: "root"}' sites/common_site_config.json > "$RUNNER_TEMP/common_site_config.json"
mv "$RUNNER_TEMP/common_site_config.json" sites/common_site_config.json

for index in rehearsal tail; do
  (
    site="${index}_site"
    database="suitetest$index"
    mariadb "${client[@]}" <<SQL
DROP DATABASE IF EXISTS \`$database\`;
CREATE DATABASE \`$database\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$database'@'%' IDENTIFIED BY 'suite-ci';
ALTER USER '$database'@'%' IDENTIFIED BY 'suite-ci';
GRANT ALL ON \`$database\`.* TO '$database'@'%';
SQL
    mariadb "${client[@]}" "$database" < "$snapshot"
    rm -rf "sites/$site"
    cp -a "$template" "sites/$site"
    jq --arg db "$database" '. + {db_name: $db, db_user: $db, db_password: "suite-ci"}' \
      "$template/site_config.json" > "sites/$site/site_config.json"
  ) &
  pids+=("$!")
done

status=0
for pid in "${pids[@]}"; do
  wait "$pid" || status=1
done
exit "$status"
