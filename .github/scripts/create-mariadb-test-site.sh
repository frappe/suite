#!/usr/bin/env bash
set -euo pipefail

# Only stock Frappe is reusable. Suite must install from the checkout being tested.
snapshot="$RUNNER_TEMP/frappe-base.sql"
options=(--db-host 127.0.0.1 --db-port 3306 --db-root-password root
  --mariadb-user-host-login-scope '%' --admin-password admin)
if [[ -s "$snapshot" ]]; then
  options+=(--source-sql "$snapshot")
fi

pilot frappe new-site test_site "${options[@]}"
if [[ ! -s "$snapshot" ]]; then
  database=$(jq -er .db_name sites/test_site/site_config.json)
  MYSQL_PWD=root mariadb-dump --host=127.0.0.1 --user=root --single-transaction --hex-blob "$database" > "$snapshot"
fi
pilot frappe --site test_site install-app suite
pilot frappe --site test_site set-config allow_tests true
pilot frappe --site test_site set-config throttle_user_limit 1000 --parse
