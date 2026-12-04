#!/usr/bin/env bash
# Run from an ephemeral CI bench, after test_site is installed and before any tests run.
set -euo pipefail
results=$GITHUB_WORKSPACE/test-results/backend
scripts=$GITHUB_WORKSPACE/.github/scripts
work=$(mktemp -d)
mkdir -p "$results"

pilot frappe --site test_site set-config allow_tests true
pilot frappe --site test_site set-config throttle_user_limit 1000 --parse
template=$(jq -er .db_name sites/test_site/site_config.json)
client=(--host 127.0.0.1 --port "${MARIADB_PORT:-3306}" --user root)
mariadb-dump "${client[@]}" --single-transaction --hex-blob "$template" > "$work/template.sql"

run_shard() {
  local shard=$1 site=test_site
  if (( shard > 0 )); then
    site="test_site_$shard"
    local db="suite_ci_$shard" password
    password=$(openssl rand -hex 24)
    mariadb "${client[@]}" <<SQL
CREATE DATABASE \`$db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER '$db'@'%' IDENTIFIED BY '$password';
GRANT ALL ON \`$db\`.* TO '$db'@'%';
SQL
    mariadb "${client[@]}" "$db" < "$work/template.sql"
    mkdir "sites/$site"
    cp -a "$work/site/." "sites/$site/"
    jq --arg db "$db" --arg password "$password" \
      '.db_name = $db | .db_user = $db | .db_password = $password' \
      "$work/site/site_config.json" > "sites/$site/site_config.json"
  fi
  cd sites
  COVERAGE_FILE="$work/.coverage" ../env/bin/python "$scripts/mariadb_test_shard.py" \
    "$shard" "$site" "$work/junit-$shard.xml"
}

cp -a sites/test_site "$work/site"
pids=()
for shard in {0..4}; do
  (set -e; run_shard "$shard") > "$work/shard-$shard.log" 2>&1 &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do
  wait "$pid" || status=1
done
cat "$work"/shard-*.log
cat "$work"/junit-*.xml > "$work/fragments.xml"
python "$scripts/merge_junit.py" "$work/fragments.xml" "$results/junit.xml"
cd sites
../env/bin/python - "$work" <<'PY'
import sys
from frappe.coverage import CodeCoverage

with CodeCoverage(True, "suite") as combined:
    combined.coverage.combine(data_paths=[sys.argv[1]])
PY
exit "$status"
