#!/usr/bin/env bash
# Backend tests on SQLite, with mypy, the Yjs comparison and the contract check beside the site's install.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"
source "$here/bench-lib.sh"
site=test_site
printf '%s\n' "$HOME/pilot/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"

frappe_head() {
  cd "$bench"
  pilot -b frappe-bench set-bench-config db_type sqlite
  pilot -b frappe-bench set-bench-config mariadb_existing false
  jq 'del(.db_type, .db_host, .db_port)' sites/common_site_config.json > /tmp/csc.json
  mv /tmp/csc.json sites/common_site_config.json
  uv pip install --quiet --python env/bin/python -e "apps/frappe[test]" "mypy~=2.4"
}

suite() {
  rm -rf "$bench/apps/suite"
  git clone -q --no-hardlinks --depth 1 "file://$GITHUB_WORKSPACE" "$bench/apps/suite"
  cd "$bench"
  uv pip install --quiet --python env/bin/python -e apps/suite
  printf 'frappe\nsuite\n' > sites/apps.txt
}

queues() {
  cd "$bench"
  for service in cache queue; do redis-server "config/redis_$service.conf" --daemonize yes; done
}

bundles() {
  npm install -g --force pnpm@12.10.1
  cd "$bench/apps/suite"
  pnpm install --frozen-lockfile
  pnpm run build:content
}

new_site() {
  cd "$bench"
  pilot new-site "$site" --admin-password admin --apps frappe suite --skip-assets
  [[ "$(site_config "$site" .db_type)" == sqlite ]]
  merge_site_config "$site" '{"allow_tests": true, "throttle_user_limit": 1000, "pause_scheduler": 1}'
  pilot frappe --site "$site" disable-scheduler
  pilot frappe --site "$site" execute suite.composition.contract.write_all
  git -C apps/suite diff --exit-code --stat -- ':(glob)frontend/src/**/contract.json'
}

mypy() { cd "$bench/apps/suite"; ../../env/bin/mypy; }

yjs() {
  cd "$bench"
  ./env/bin/python apps/suite/suite/content/tests/differential/compact.py "$RUNNER_TEMP/compacted.json"
  node apps/suite/suite/content/tests/differential/judge.cjs "$RUNNER_TEMP/compacted.json"
}

task frappe_head
task suite frappe_head
task queues
task bundles suite
task new_site suite queues
[[ "${SKIP_CHECKS:-}" == 1 ]] || { task mypy suite; task yjs bundles; }
finish
