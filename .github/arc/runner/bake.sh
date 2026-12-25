#!/usr/bin/env bash
# Make what jobs would otherwise download or install, under /out for the runner image: bake.sh modules|sites|backend
# It runs the scripts that the jobs run, so the image holds what they would have made.
set -euo pipefail
export RUNNER_TEMP=/tmp/bake GITHUB_PATH=/dev/null GITHUB_WORKSPACE="$HOME/_work/suite/suite" GITHUB_REPOSITORY=frappe/suite
export GITHUB_SHA="$SUITE_SHA"
mkdir -p "$RUNNER_TEMP" "$GITHUB_WORKSPACE"
bash /opt/ci/checkout.sh
cd "$GITHUB_WORKSPACE"
ci=.github/scripts/ci
key() { bash "$ci/site-keys.sh" ${2:-} | sed -n "s/^$1=//p"; }
keep() { mkdir -p "/out/opt/ci/cache"; mv "$1" "/out/opt/ci/cache/$2"; }

modules() {
  local baked
  baked="$(bash "$ci/install-node-modules.sh" where)"
  mkdir -p "/out$baked"
  bash "$ci/install-node-modules.sh"
  mv node_modules "/out$baked/"
  mv frontend/packages/collab-client/node_modules "/out$baked/collab-client"
  # The packages link to the repository's own ones, which every job has in the same place.
  mkdir "/out$baked/frontend"
  ln -s "$GITHUB_WORKSPACE/frontend/packages" "/out$baked/frontend/packages"
}

# Sites for each E2E suite, Flock, the suites' packages and their browser.
sites() {
  local pilot=/out/home/runner/pilot/.ci
  mkdir -p "$HOME/pilot/.ci/browsers" "$pilot/e2e"
  # Each job sets its site's configuration itself, after it copied the site.
  SITE_CONFIG='{"allow_tests":true,"suite_cloud_url":"https://e2e.suite.local","suite_cloud_tenant":"suite.localhost","suite_cloud_secret":"e2e"}' \
    ASSETS="" BROWSERS=chromium-shell MEET_E2E_BACKEND=flock KEEP_SUITE_SITE=1 bash "$ci/bench-up.sh"
  cp e2e/{package.json,yarn.lock} "$pilot/e2e/"
  mv e2e/node_modules "$pilot/e2e/"
  mv "$HOME/pilot/.ci/browsers" "$pilot/"
  keep "$HOME/.cache/bench-sites-suite" "$(key sites)"
  keep "$HOME/.cache/bench-sites" "$(key sites meet)"
  keep "$HOME/.cache/frappe-site" "$(key frappe_site)"
  keep "$HOME/flock" "$(key flock)"
}

backend() {
  bash "$ci/backend.sh"
  keep "$HOME/.cache/suite-sqlite-site" "$(key sqlite_site)"
  keep "$HOME/.cache/suite-bundles" "$(key exact_bundles)"
}

"$1"
du -sh /out/opt/ci/*/* /out/home/runner/pilot/.ci/* 2> /dev/null || true
