#!/usr/bin/env bash
# Bring up a bench for the backend tests, with an SQLite site, or for backend-checks.sh: backend.sh [checks]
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
  record_impact
  printf 'frappe\nsuite\n' > sites/apps.txt
}

queues() {
  cd "$bench"
  for service in cache queue; do redis-server "config/redis_$service.conf" --daemonize yes; done
}

# Bundles and an installed site come from the cache where nothing they are made of changed.
bundles() {
  cd "$bench/apps/suite"
  if [[ ! -f "$bundle_cache/bundles.tar.xz" && -n "${BUNDLES_FROM_BUILD:-}" ]]; then
    # The run's frontend build has them.
    python3 "$here/artifact.py" get assets "$RUNNER_TEMP/assets"
    tar -xzf "$RUNNER_TEMP/assets/assets.tar.gz" --wildcards 'suite/*/content/dist'
  elif [[ ! -f "$bundle_cache/bundles.tar.xz" ]]; then
    bash "$here/install-node-modules.sh"
    pnpm run build:content
    mkdir -p "$bundle_cache"
    tar -cf - suite/*/content/dist | xz -T0 -6 > "$bundle_cache/bundles.tar.xz"
  else
    tar -xJf "$bundle_cache/bundles.tar.xz"
    return
  fi
  if [[ -n "${BUNDLES_FROM_BUILD:-}" ]]; then
    mkdir -p "$bundle_cache"
    tar -cf - suite/*/content/dist | xz -T0 -6 > "$bundle_cache/bundles.tar.xz"
  fi
}

new_site() {
  cd "$bench"
  if [[ -d "$site_cache/$site" ]]; then
    cp -a "$site_cache/$site" sites/
  else
    pilot new-site "$site" --admin-password admin --apps frappe suite --skip-assets
    [[ "$(site_config "$site" .db_type)" == sqlite ]]
    merge_site_config "$site" '{"allow_tests": true, "throttle_user_limit": 1000, "pause_scheduler": 1}'
    pilot frappe --site "$site" disable-scheduler
    mkdir -p "$site_cache"
    cp -a "sites/$site" "$site_cache/"
  fi
}

# Some tests read yjs, which a bench with cached bundles has not installed.
yjs_package() {
  cd "$bench/apps/suite"
  [[ ! -d node_modules/yjs ]] || return 0
  npm install --silent --no-audit --no-fund --no-package-lock --prefix "$RUNNER_TEMP/yjs" "yjs@$(jq -r .dependencies.yjs package.json)"
  mkdir -p node_modules
  ln -s "$RUNNER_TEMP/yjs/node_modules/yjs" node_modules/yjs
}

task system
task frappe_head system
task suite frappe_head
task queues system
if [[ "${1:-}" == checks ]]; then
  task yjs_package suite
  [[ "${SITE_INSTALLED:-}" != 1 ]] || task new_site suite queues
else
  task bundles suite
  task new_site suite queues
  task yjs_package bundles
fi
finish
