#!/usr/bin/env bash
# Install a site on the seed's bench: once with Frappe alone, then with Suite, dumping both.
set -euo pipefail
source "$(dirname "$0")/bench-lib.sh"
site=suite.test
out="$HOME/pilot/.ci/mariadb"
cd "$bench"
start_mariadb
wait_for_mariadb
pilot -b frappe-bench start > "$RUNNER_TEMP/pilot.log" 2>&1 &
curl --fail --silent --show-error --retry 30 --retry-connrefused --retry-delay 1 http://127.0.0.1:7000/api/v1/health
mkdir -p "$out"
time pilot new-site "$site" --admin-password admin --apps frappe --skip-assets
db_name="$(jq -er .db_name "sites/$site/site_config.json")"
dump() { mariadb-dump --host=127.0.0.1 --port=3306 --user=root --single-transaction --hex-blob "$db_name" > "$out/$1.sql"; cp -a "sites/$site" "$out/$1"; }
dump frappe
time pilot frappe --site "$site" install-app suite
dump suite
pkill -f 'pilot' || true
