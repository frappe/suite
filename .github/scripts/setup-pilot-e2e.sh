#!/usr/bin/env bash
set -euo pipefail

# Older runner images and GitHub-hosted fork jobs need the same Pilot release.
pilot_version=v1.0.0-rc.5
export PATH="$HOME/pilot/bin:$HOME/.local/bin:$PATH"
if [[ "$(pilot --version 2>/dev/null || true)" != "pilot $pilot_version" ]]; then
  curl -fsSL https://raw.githubusercontent.com/frappe/pilot/develop/install.sh | sh -s -- --ci --version "$pilot_version"
fi
printf '%s\n' "$HOME/pilot/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"

bench_dir="$HOME/pilot/benches/frappe-bench"
if [[ -x "$bench_dir/env/bin/python" && -d "$bench_dir/apps/frappe" ]]; then
  echo "::notice::Using pre-baked Pilot frappe-bench from runner image"
  rm -rf "$bench_dir/logs"/* "$bench_dir/apps/suite"
else
  pilot new frappe-bench --frappe-branch develop
  pilot -b frappe-bench set-bench-config admin_allow_site_to_pilot_communication false
  pilot -b frappe-bench set-bench-config mariadb_existing true
  pilot -b frappe-bench set-bench-config mariadb_host 127.0.0.1
  pilot -b frappe-bench set-bench-config mariadb_port 3306
  pilot -b frappe-bench set-bench-config mariadb_admin_user root
  pilot -b frappe-bench set-bench-config mariadb_password root
  pilot -b frappe-bench set-bench-config watch_apps_js false
  pilot -b frappe-bench set-bench-config lite_mode_enabled false
  pilot -b frappe-bench set-bench-config reload_python false
  pilot -b frappe-bench init
fi

cd "$bench_dir"
CI=Yes pilot get-app "$GITHUB_WORKSPACE" --branch "$(git -C "$GITHUB_WORKSPACE" rev-parse HEAD)" --skip-assets
if [[ ${SKIP_SUITE_BUILD:-0} != 1 ]]; then
  CI=Yes pilot build --app suite
fi
printf '[client]\nskip-ssl\n' > "$HOME/.my.cnf"
# Production runs with this on. Only Meet is known to pass with it.
snapshot_isolation=OFF
if [[ ${GITHUB_WORKFLOW:-} == "Meet E2E Tests" ]]; then
  snapshot_isolation=ON
fi
mariadb --host 127.0.0.1 --port 3306 -u root -proot -e "
  SET GLOBAL character_set_server = 'utf8mb4';
  SET GLOBAL collation_server = 'utf8mb4_unicode_ci';
  SET GLOBAL innodb_flush_log_at_trx_commit = 0;
  SET GLOBAL sync_binlog = 0;
  SET GLOBAL innodb_snapshot_isolation = $snapshot_isolation;
"

# `pilot start` serves every page and API call from one Python process and runs jobs on one worker,
# which the parallel tests keep waiting. Gunicorn takes its port, and three more workers join it.
sed -i -e '/^http_port *=/d' -e '/^\[bench\]/a http_port = 8001' bench.toml
# Socket.IO drops a site's namespace when its last page leaves, also while the next page is still signing in to it.
sed -i 's/cleanupEmptyChildNamespaces: true/cleanupEmptyChildNamespaces: false/' apps/frappe/realtime/index.js
pilot start > "$RUNNER_TEMP/pilot.log" 2>&1 &
curl --fail --silent --show-error --retry 30 --retry-connrefused --retry-delay 2 \
  http://127.0.0.1:7000/api/v1/health
(
  cd sites
  ../env/bin/gunicorn --bind 0.0.0.0:8000 --workers 4 --threads 8 --worker-class gthread --timeout 120 \
    --preload 'frappe.app:application_with_statics()' > "$RUNNER_TEMP/web.log" 2>&1 &
  for _ in 1 2 3; do
    ../env/bin/python -m frappe.utils.bench_helper frappe worker --queue short,default,long >> "$RUNNER_TEMP/workers.log" 2>&1 &
  done
  # Every test signs in as the same few users, so together they pass the limits of one user.
  cache_url="$(jq -r .redis_cache common_site_config.json)"
  while sleep 10; do
    redis-cli -u "$cache_url" --scan --pattern '*rl:suite.*' | xargs -r redis-cli -u "$cache_url" del
  done > /dev/null 2>&1 &
)
