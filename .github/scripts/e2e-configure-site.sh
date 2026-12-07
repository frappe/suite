#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/pilot/bin:$HOME/.local/bin:$PATH"
bench_dir="$HOME/pilot/benches/frappe-bench"
site="${E2E_SITE:?E2E_SITE required}"
site_cache_dir="$HOME/.cache/e2e-sites/$site"
cd "$bench_dir"

assets_complete() {
  [[ -d apps/suite/suite/public/frontend ]] \
    && [[ -s apps/suite/suite/www/suite.html ]] \
    && [[ -s apps/suite/suite/www/service-worker.js ]] \
    && [[ -d apps/suite/suite/public/noise-suppression ]] \
    && [[ -s apps/suite/suite/writer/content/dist/checker.cjs ]] \
    && [[ -s apps/suite/suite/sheets/content/dist/checker.cjs ]] \
    && [[ -s apps/suite/suite/slides/content/dist/checker.cjs ]]
}

build_pid=""
if [[ "${ASSETS_HIT:-}" == "true" ]] && assets_complete; then
  echo "::notice::E2E frontend assets cache HIT — skipping pilot build"
  mkdir -p sites/assets
  ln -sfn ../../apps/suite/suite/public sites/assets/suite
else
  echo "::notice::E2E frontend assets cache MISS — running pilot build --app suite"
  (CI=Yes pilot build --app suite) > "$RUNNER_TEMP/suite-build.log" 2>&1 &
  build_pid=$!
fi

extra_pid=""
if [[ -n "${PARALLEL_CMD:-}" ]]; then
  (eval "$PARALLEL_CMD") > "$RUNNER_TEMP/e2e-parallel.log" 2>&1 &
  extra_pid=$!
fi

status=0
if [[ "${SITE_HIT:-}" == "true" && -f "$site_cache_dir/dump.sql" && -d "$site_cache_dir/site" ]]; then
  echo "::notice::E2E site snapshot HIT — restoring MariaDB dump for $site"
  rm -rf "sites/$site"
  cp -a "$site_cache_dir/site" "sites/$site"
  db_name="$(jq -er .db_name "sites/$site/site_config.json")"
  db_user="$(jq -er '.db_user // .db_name' "sites/$site/site_config.json")"
  db_pass="$(jq -er .db_password "sites/$site/site_config.json")"
  export MYSQL_PWD=root
  mariadb --host 127.0.0.1 --port 3306 -u root <<SQL
DROP DATABASE IF EXISTS \`$db_name\`;
CREATE DATABASE \`$db_name\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$db_user'@'%' IDENTIFIED BY '$db_pass';
ALTER USER '$db_user'@'%' IDENTIFIED BY '$db_pass';
GRANT ALL ON \`$db_name\`.* TO '$db_user'@'%';
FLUSH PRIVILEGES;
SQL
  mariadb --host 127.0.0.1 --port 3306 -u root "$db_name" < "$site_cache_dir/dump.sql"
  if [[ -n "${SITE_EXTRA_JSON:-}" ]]; then
    jq --argjson extra "$SITE_EXTRA_JSON" '. + $extra' "sites/$site/site_config.json" > "$RUNNER_TEMP/sc.json"
    mv "$RUNNER_TEMP/sc.json" "sites/$site/site_config.json"
  fi
else
  echo "::notice::E2E site snapshot MISS — running pilot new-site for $site"
  pilot new-site "$site" --admin-password admin --apps frappe suite --skip-assets || status=$?
  if [[ "$status" -eq 0 && -n "${SITE_EXTRA_JSON:-}" ]]; then
    jq --argjson extra "$SITE_EXTRA_JSON" '. + $extra' "sites/$site/site_config.json" > "$RUNNER_TEMP/sc.json"
    mv "$RUNNER_TEMP/sc.json" "sites/$site/site_config.json"
  fi
  if [[ "$status" -eq 0 && -n "${POST_NEW_SITE_CMD:-}" ]]; then
    eval "$POST_NEW_SITE_CMD" || status=$?
  fi
  if [[ "$status" -eq 0 && "${SAVE_SITE_CACHE:-1}" == "1" ]]; then
    rm -rf "$site_cache_dir"
    mkdir -p "$site_cache_dir"
    cp -a "sites/$site" "$site_cache_dir/site"
    db_name="$(jq -er .db_name "sites/$site/site_config.json")"
    export MYSQL_PWD=root
    mariadb-dump --host 127.0.0.1 --port 3306 -u root --single-transaction --hex-blob "$db_name" > "$site_cache_dir/dump.sql"
  fi
fi

if [[ "$status" -eq 0 && "${ENABLE_SCHEDULE:-0}" == "1" ]]; then
  jq 'del(.pause_scheduler)' "sites/$site/site_config.json" > "$RUNNER_TEMP/sc-sched.json"
  mv "$RUNNER_TEMP/sc-sched.json" "sites/$site/site_config.json"
  pilot frappe set-config -g scheduler_tick_interval 5 || status=$?
  pilot frappe --site "$site" enable-scheduler || status=$?
  pilot frappe --site "$site" execute suite.tests.ci_smoke.enable_scheduler_smoke_logging || status=$?
fi

if [[ -n "$build_pid" ]]; then
  wait "$build_pid" || status=1
  cat "$RUNNER_TEMP/suite-build.log"
fi
if [[ -n "$extra_pid" ]]; then
  wait "$extra_pid" || status=1
  cat "$RUNNER_TEMP/e2e-parallel.log"
fi
exit "$status"
