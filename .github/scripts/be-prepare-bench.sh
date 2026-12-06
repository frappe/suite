#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/pilot/bin:$HOME/.local/bin:$PATH"
printf '%s\n' "$HOME/pilot/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"
bench_dir="$HOME/pilot/benches/frappe-bench"

if [[ "${BENCH_HIT:-}" == "true" && -d "$bench_dir/env" ]]; then
  echo "::notice::Backend bench cache HIT — updating suite checkout in place"
  cd "$bench_dir"
  git -C apps/suite fetch --no-tags --depth 1 "$GITHUB_WORKSPACE" HEAD
  git -C apps/suite checkout -f FETCH_HEAD
  git -C apps/suite clean -fdx

  missing_pkgs=()
  command -v redis-server >/dev/null || missing_pkgs+=(redis-server)
  ldconfig -p | grep -q libmariadb.so.3 || missing_pkgs+=(libmariadb3)
  if [[ "$DB_ENGINE" == mariadb ]]; then
    command -v mariadb >/dev/null || missing_pkgs+=(mariadb-client)
  fi
  if [[ "${#missing_pkgs[@]}" -gt 0 ]]; then
    echo 'man-db man-db/auto-update boolean false' | sudo debconf-set-selections
    sudo apt-get update -qq && sudo apt-get install -y -qq --no-install-recommends "${missing_pkgs[@]}"
  fi
elif [[ -x "$bench_dir/env/bin/python" && -d "$bench_dir/apps/frappe" ]]; then
  echo "::notice::Backend bench cache MISS — reusing pre-baked Pilot bench ($DB_ENGINE)"
  rm -rf "$bench_dir/logs"/* "$bench_dir/apps/suite"
  if [[ "$DB_ENGINE" == sqlite ]]; then
    pilot -b frappe-bench set-bench-config db_type sqlite
    pilot -b frappe-bench set-bench-config mariadb_existing false
    jq 'del(.db_host, .db_port) + {db_type: "sqlite"}' \
      "$bench_dir/sites/common_site_config.json" > /tmp/csc.json
    mv /tmp/csc.json "$bench_dir/sites/common_site_config.json"
  fi
  cd "$bench_dir"
  git -C apps/frappe fetch --no-tags --depth 1 origin develop
  git -C apps/frappe checkout -f FETCH_HEAD
  uv pip install --quiet --python env/bin/python -e "apps/frappe[test]" "mypy~=2.4"
  CI=Yes pilot get-app "$GITHUB_WORKSPACE" --branch "$GITHUB_SHA" --skip-assets
  # FastAPI 0.165.1 calls the pre-1.46 logging API on every Flow health check.
  if [[ "$DB_ENGINE" == mariadb ]] && env/bin/python -c 'from importlib.metadata import version; raise SystemExit(version("fastapi") != "0.165.1" or version("opentelemetry-api") != "1.46.0")'; then
    uv pip install --quiet --python env/bin/python 'opentelemetry-api~=1.45.0'
  fi

  missing_pkgs=()
  command -v redis-server >/dev/null || missing_pkgs+=(redis-server)
  ldconfig -p | grep -q libmariadb.so.3 || missing_pkgs+=(libmariadb3)
  if [[ "$DB_ENGINE" == mariadb ]]; then
    command -v mariadb >/dev/null || missing_pkgs+=(mariadb-client)
  fi
  if [[ "${#missing_pkgs[@]}" -gt 0 ]]; then
    echo 'man-db man-db/auto-update boolean false' | sudo debconf-set-selections
    sudo apt-get update -qq && sudo apt-get install -y -qq --no-install-recommends "${missing_pkgs[@]}"
  fi
else
  echo "::notice::Backend bench cache MISS — initializing Pilot bench ($DB_ENGINE)"
  echo 'man-db man-db/auto-update boolean false' | sudo debconf-set-selections
  curl -fsSL https://raw.githubusercontent.com/frappe/pilot/develop/install.sh | sh -s -- --ci
  pilot new frappe-bench --frappe-branch develop --database "$DB_ENGINE"
  pilot -b frappe-bench set-bench-config admin_allow_site_to_pilot_communication false
  if [[ "$DB_ENGINE" == mariadb ]]; then
    pilot -b frappe-bench set-bench-config mariadb_existing true
    pilot -b frappe-bench set-bench-config mariadb_host 127.0.0.1
    pilot -b frappe-bench set-bench-config mariadb_port 3306
    pilot -b frappe-bench set-bench-config mariadb_admin_user root
    pilot -b frappe-bench set-bench-config mariadb_password root
  fi
  pilot -b frappe-bench init --skip-frontend
  cd "$bench_dir"
  uv pip install --python env/bin/python -e "apps/frappe[test]" "mypy~=2.4"
  CI=Yes pilot get-app "$GITHUB_WORKSPACE" --branch "$GITHUB_SHA" --skip-assets
  # FastAPI 0.165.1 calls the pre-1.46 logging API on every Flow health check.
  if [[ "$DB_ENGINE" == mariadb ]] && env/bin/python -c 'from importlib.metadata import version; raise SystemExit(version("fastapi") != "0.165.1" or version("opentelemetry-api") != "1.46.0")'; then
    uv pip install --python env/bin/python 'opentelemetry-api~=1.45.0'
  fi
fi

if [[ "$DB_ENGINE" == mariadb ]]; then
  # The external MariaDB service has no utf8mb4 defaults; Frappe needs them.
  printf '[client]\nskip-ssl\n' > ~/.my.cnf
  mariadb --host 127.0.0.1 --port 3306 -u root -proot -e "SET GLOBAL character_set_server = 'utf8mb4'; SET GLOBAL collation_server = 'utf8mb4_unicode_ci'; SET GLOBAL innodb_snapshot_isolation = OFF; SET GLOBAL innodb_flush_log_at_trx_commit = 0; SET GLOBAL sync_binlog = 0; SET GLOBAL innodb_buffer_pool_size = 536870912; SET GLOBAL table_open_cache = 4000; SET GLOBAL innodb_adaptive_hash_index = OFF; SET GLOBAL innodb_stats_on_metadata = OFF"
fi

rm -rf "$bench_dir/logs"/* "$bench_dir/sites/test_site"* "$bench_dir/sites/rehearsal_site" "$bench_dir/sites/tail_site"
