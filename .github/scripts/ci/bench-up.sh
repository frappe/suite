#!/usr/bin/env bash
# Bring up this commit's bench with one site at http://suite.localhost:8000, everything in parallel.
#   SITE_CONFIG     JSON merged into the site's config
#   ASSETS          artifact with the built frontend; "" to skip it
#   BROWSERS        Playwright browsers to install
#   WEB_WORKERS     gunicorn processes
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"
source "$here/bench-lib.sh"
site=suite.localhost
snapshot="$HOME/.cache/frappe-site"

mdb() { start_mariadb "${MARIADB_IMAGE:-mariadb:10.6}"; wait_for_mariadb; }

suite() {
  rm -rf "$bench/apps/suite"
  git clone -q --no-hardlinks --depth 1 "file://$GITHUB_WORKSPACE" "$bench/apps/suite"
  cd "$bench"
  uv pip install --quiet --python env/bin/python -e apps/suite
  printf 'frappe\nsuite\n' > sites/apps.txt
  mkdir -p sites/assets
  ln -sfn ../../apps/suite/suite/public sites/assets/suite
}

queues() {
  cd "$bench"
  for service in cache queue; do redis-server "config/redis_$service.conf" --daemonize yes; done
}

# Frappe's own install rarely changes, so it can come from a dump. Suite is always installed fresh.
frappe_site() {
  cd "$bench"
  if [[ -f "$snapshot/dump.sql" ]]; then
    restore_site "$site" "$snapshot"
    return
  fi
  pilot new-site "$site" --admin-password admin --apps frappe --skip-assets
  rm -rf "$snapshot"; mkdir -p "$snapshot"
  dump_site "$site" "$snapshot"
}

suite_site() {
  cd "$bench"
  pilot frappe --site "$site" install-app suite
  merge_site_config "$site" "${SITE_CONFIG:-{\}}"
}

e2e_deps() { cd "$GITHUB_WORKSPACE/e2e"; yarn install --frozen-lockfile --non-interactive; }

browsers() {
  cd "$GITHUB_WORKSPACE/e2e"
  for browser in ${BROWSERS:-}; do
    if [[ "$browser" == chromium-shell ]]; then yarn -s playwright install chromium --only-shell
    else yarn -s playwright install "$browser"; fi
  done
}

assets() {
  [[ -n "${ASSETS:-}" ]] || return 0
  bash "$here/wait-artifact.sh" "$ASSETS" "$RUNNER_TEMP/assets"
  tar -C "$bench/apps/suite" -xzf "$RUNNER_TEMP/assets/assets.tar.gz"
}

web() {
  bash "$here/bench-start.sh"
  curl --fail --silent --show-error --retry 60 --retry-all-errors --retry-delay 1 --retry-max-time 60 "http://$site:8000/api/method/ping"
}

# Each web process fills its caches on its first page, which is slow enough to fail the first tests.
warm() {
  local jar="$RUNNER_TEMP/warm-cookies" origin="http://$site:8000" path
  curl --fail --silent --output /dev/null --cookie-jar "$jar" --data 'usr=Administrator&pwd=admin' "$origin/api/method/login"
  for _ in {1..6}; do
    for path in /drive /mail /calendar /meet/ /api/suite/account /api/suite/drive/roots; do
      echo "$origin$path"
    done
  done | xargs -P 12 -n 1 curl --silent --output /dev/null --cookie "$jar" --write-out '%{http_code} %{time_total} %{url}\n'
}

printf '%s\n' "$HOME/pilot/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"
echo "127.0.0.1 $site" | sudo tee -a /etc/hosts > /dev/null
task mdb
task suite
task queues
task frappe_site mdb queues
task suite_site frappe_site suite
task e2e_deps
task browsers e2e_deps
task assets suite_site
task web suite_site
task warm web assets
if [[ -n "${MEET_E2E_BACKEND:-}" ]]; then source "$here/meet-tasks.sh"; fi
finish
