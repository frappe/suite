#!/usr/bin/env bash
# Backend tests on SQLite, with mypy, the Yjs comparison and the contract check beside the site's install.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"
source "$here/bench-lib.sh"
site=test_site
site_cache="$HOME/.cache/suite-sqlite-site"
bundle_cache="$HOME/.cache/suite-bundles"
printf '%s\n' "$HOME/pilot/bin" "$HOME/pilot/.ci/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"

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
  cp -a "$GITHUB_WORKSPACE" "$bench/apps/suite"
  cd "$bench"
  uv pip install --quiet --python env/bin/python -e apps/suite
  printf 'frappe\nsuite\n' > sites/apps.txt
}

queues() {
  cd "$bench"
  for service in cache queue; do redis-server "config/redis_$service.conf" --daemonize yes; done
}

# Bundles and an installed site come from the cache where nothing they are made of changed.
bundles() {
  cd "$bench/apps/suite"
  if [[ ! -f "$bundle_cache/bundles.tar.gz" ]]; then
    bash "$here/install-node-modules.sh"
    pnpm run build:content
    mkdir -p "$bundle_cache"
    tar -czf "$bundle_cache/bundles.tar.gz" suite/*/content/dist
  else
    tar -xzf "$bundle_cache/bundles.tar.gz"
  fi
}

new_site() {
  cd "$bench"
  if [[ -d "$site_cache/$site" ]]; then
    cp -a "$site_cache/$site" sites/
  else
    pilot new-site "$site" --admin-password admin --apps frappe suite --skip-assets
    mkdir -p "$site_cache"
    cp -a "sites/$site" "$site_cache/"
  fi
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
  # The judge needs yjs alone, which a bench with cached bundles has not installed.
  [[ -d apps/suite/node_modules/yjs ]] || npm install --silent --no-audit --no-fund --no-package-lock --prefix "$RUNNER_TEMP/yjs" "yjs@$(jq -r .dependencies.yjs apps/suite/package.json)"
  [[ -d apps/suite/node_modules/yjs ]] || { mkdir -p apps/suite/node_modules; ln -s "$RUNNER_TEMP/yjs/node_modules/yjs" apps/suite/node_modules/yjs; }
  node apps/suite/suite/content/tests/differential/judge.cjs "$RUNNER_TEMP/compacted.json"
}

task system
task frappe_head system
task suite frappe_head
task queues system
task bundles suite
task new_site suite queues
[[ "${SKIP_CHECKS:-}" == 1 ]] || { task mypy suite; task yjs bundles; }
finish
