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
workspace="/out$GITHUB_WORKSPACE"
key() { bash "$ci/site-keys.sh" ${2:-} | sed -n "s/^$1=//p"; }
keep() { mkdir -p "/out/opt/ci/cache"; mv "$1" "/out/opt/ci/cache/$2"; }

# In the workspace itself, where the jobs find them as if they had installed them: some tests fail on packages behind a link.
modules() {
  bash "$ci/install-node-modules.sh"
  bash "$ci/install-node-modules.sh" lock > node_modules/.baked
  mkdir -p "$workspace/frontend/packages/collab-client"
  mv node_modules "$workspace/"
  mv frontend/packages/collab-client/node_modules "$workspace/frontend/packages/collab-client/"
}

# Sites for each E2E suite, Flock, the suites' packages and their browser.
sites() {
  local pilot=/out/home/runner/pilot/.ci
  mkdir -p "$HOME/pilot/.ci/browsers" "$pilot" "$workspace/e2e"
  # Each job sets its site's configuration itself, after it copied the site.
  SITE_CONFIG='{"allow_tests":true,"suite_cloud_url":"https://e2e.suite.local","suite_cloud_tenant":"suite.localhost","suite_cloud_secret":"e2e"}' \
    ASSETS="" BROWSERS=chromium-shell MEET_E2E_BACKEND=flock KEEP_SUITE_SITE=1 bash "$ci/bench-up.sh"
  cp e2e/yarn.lock e2e/node_modules/.baked
  mv e2e/node_modules "$workspace/e2e/"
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
du -sh /out/opt/ci/*/* "$workspace"/* /out/home/runner/pilot/.ci/* 2> /dev/null || true
