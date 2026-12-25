#!/usr/bin/env bash
# Bring up a bench and run one E2E suite against it: e2e.sh unified|drive|meet <shard>
set -euo pipefail
suite=$1
declare -A directories=([unified]=unified-frontend [drive]=drive-backed-apps [meet]=meet)
directory="${directories[$suite]}"
export E2E_SHARD="$directory $2"
here="$(dirname "$(readlink -f "$0")")"
source "$here/bench-lib.sh"
origin=http://suite.localhost:8000
cores="$(bash "$here/../effective-cpus.sh")"
config='{"allow_tests":true,"storage_v2":1,"ignore_csrf":1,"host_name":"http://suite.localhost:8000","pause_scheduler":1}'
export BROWSERS=chromium-shell ASSETS="${ASSETS-assets}"
if [[ "$suite" == meet ]]; then
  ASSETS="${ASSETS:+$ASSETS noise}"
  # Chrome comes with the runners' images. Firefox's calls run on develop and every night.
  export BROWSERS= MEET_E2E_BACKEND=flock E2E_CHEAP_VIDEO=1 FLOCK_URL=http://127.0.0.1:7880
  config="$(jq -c '. + {suite_cloud_url: "https://e2e.suite.local", suite_cloud_tenant: "suite.localhost", suite_cloud_secret: "e2e"}' <<< "$config")"
fi
# Our box has Chrome, and takes ten seconds to download the shell.
if [[ -n "${E2E_ONLY:-}" ]] && ! [[ -d "$HOME/pilot/.ci/browsers" ]]; then export BROWSERS=; fi
SITE_CONFIG="$config" bash "$here/bench-up.sh"

export BASE_URL=$origin BENCH_WEB_URL=$origin BENCH_SITE=suite.localhost CI=true
export BENCH_PATH="$HOME/pilot/benches/frappe-bench"
if [[ "$suite" != meet ]]; then
  # The shell is a third cheaper than Chrome, but has no H264, which calls need.
  E2E_CHROME_PATH="$(find "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" -type f \( -name chrome-headless-shell -o -name headless_shell \) 2> /dev/null | head -1 || true)"
  if [[ -n "$E2E_CHROME_PATH" ]]; then export E2E_CHROME_PATH; else unset E2E_CHROME_PATH; fi
  (cd "$BENCH_PATH/sites" && ../env/bin/python -m frappe.utils.bench_helper frappe --site suite.localhost execute suite.api.account.mark_onboarded)
fi
cd "$GITHUB_WORKSPACE/e2e"
# Enough browsers to keep the bench busy, and no more, or pages time out.
case "$suite" in
  unified) workers=$((cores > 4 ? cores * 7 / 10 : 3)) ;;
  drive) workers=$((cores > 4 ? cores / 2 : 3)) ;;
  meet) workers=$((cores / 2)) ;;
esac
export PLAYWRIGHT_WORKERS=$workers PLAYWRIGHT_JUNIT_INCLUDE_PROJECT_IN_TEST_NAME=1
if [[ -n "${IMPACT_DIR:-}" ]]; then
  # One test at a time, so that whatever runs belongs to it.
  PLAYWRIGHT_WORKERS=1
  reporters=(--reporter="list,$here/impact/reporter.mjs")
fi
yarn -s playwright test -c "$directory/playwright.config.ts" --workers="$PLAYWRIGHT_WORKERS" --test-list="$RUNNER_TEMP/shard" ${reporters[@]+"${reporters[@]}"}
