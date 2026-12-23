#!/usr/bin/env bash
# Bring up a bench and run one E2E suite against it: e2e.sh unified|drive|meet [shard]
set -euo pipefail
suite=$1 shard=${2:-1/1}
here="$(dirname "$(readlink -f "$0")")"
origin=http://suite.localhost:8000
cores="$(bash "$here/../effective-cpus.sh")"
config='{"allow_tests":true,"storage_v2":1,"ignore_csrf":1,"host_name":"http://suite.localhost:8000","pause_scheduler":1}'
export BROWSERS=chromium-shell ASSETS="${ASSETS-assets}"
if [[ "$suite" == meet ]]; then
  export BROWSERS=firefox MEET_E2E_BACKEND=flock E2E_CHEAP_VIDEO=1 FLOCK_URL=http://127.0.0.1:7880 SFU_URL=http://localhost:3000
  config="$(jq -c '. + {sfu_secret: "e2e-test-secret-key-12345", sfu_server_url: "http://localhost", sfu_server_port: "3000",
    suite_cloud_url: "https://e2e.suite.local", suite_cloud_tenant: "suite.localhost", suite_cloud_secret: "e2e"}' <<< "$config")"
fi
SITE_CONFIG="$config" bash "$here/bench-up.sh"

export BASE_URL=$origin BENCH_WEB_URL=$origin BENCH_SITE=suite.localhost CI=true
export BENCH_PATH="$HOME/pilot/benches/frappe-bench"
if [[ "$suite" != meet ]]; then
  # The shell is a third cheaper than Chrome, but has no H264, which calls need.
  E2E_CHROME_PATH="$(find ~/.cache/ms-playwright -type f \( -name chrome-headless-shell -o -name headless_shell \) | head -1)"
  export E2E_CHROME_PATH
  (cd "$BENCH_PATH/sites" && ../env/bin/python -m frappe.utils.bench_helper frappe --site suite.localhost execute suite.api.account.mark_onboarded)
fi
trap '(cd "$BENCH_PATH" && MYSQL_PWD=root mariadb --host=127.0.0.1 --user=root -t "$(jq -r .db_name sites/suite.localhost/site_config.json)" -e "select creation, method, left(error, 3000) from \`tabError Log\` order by creation desc limit 40") > "$RUNNER_TEMP/bench-logs/error-log.txt" 2>&1 || true' EXIT
cd "$GITHUB_WORKSPACE/e2e"
cpu() { awk '/usage_usec/{print int($2 / 1000000)}' /sys/fs/cgroup/cpu.stat; }
before=$(cpu)
case "$suite" in
  unified) PLAYWRIGHT_WORKERS="${WORKERS:-$((cores * 7 / 10))}" yarn test:unified-all --shard="$shard" ;;
  drive) yarn test:drive-backed-apps --workers="${WORKERS:-$((cores / 2))}" --shard="$shard" ;;
  meet) yarn test:meet --workers="${WORKERS:-$((cores / 2))}" --shard="$shard" ;;
esac
echo "CPU seconds $(($(cpu) - before))"
