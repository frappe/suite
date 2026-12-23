#!/usr/bin/env bash
# Bring up this commit's bench with one site at http://suite.localhost:8000, everything in parallel.
#   SITE_CONFIG     JSON merged into the site's config
#   ASSETS          artifacts of the built frontend to unpack; "" for none
#   BROWSERS        Playwright browsers to install
#   WEB_WORKERS     gunicorn processes
#   E2E_SHARD       "<suite directory> <i/n>" to choose the tests of, listed in $RUNNER_TEMP/shard
#   MAIL            1 for a mail server, with Mailroom and Suite Cloud connected to it
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"
source "$here/bench-lib.sh"
site=suite.localhost
snapshot="$HOME/.cache/frappe-site"
suite_snapshot="$HOME/.cache/suite-site"

mdb() { start_mariadb mariadb:10.6; wait_for_mariadb || { cat "$RUNNER_TEMP/bench-logs/mariadb.log"; return 1; }; }

suite() {
  rm -rf "$bench/apps/suite"
  cp -a "$GITHUB_WORKSPACE" "$bench/apps/suite"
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

# A site with Frappe alone, and one with Suite as well, come from a dump where the job restored one from the cache.
frappe_site() {
  cd "$bench"
  if [[ -f "$snapshot/dump.sql" && -f "$suite_snapshot/dump.sql" ]]; then
    restore_site "$site" "$suite_snapshot"
  elif [[ -f "$snapshot/dump.sql" ]]; then
    restore_site "$site" "$snapshot"
  else
    pilot new-site "$site" --admin-password admin --apps frappe --skip-assets
    rm -rf "$snapshot"; mkdir -p "$snapshot"
    dump_site "$site" "$snapshot"
  fi
}

suite_site() {
  cd "$bench"
  if ! installed "$site" suite; then
    pilot frappe --site "$site" install-app suite
    rm -rf "$suite_snapshot"; mkdir -p "$suite_snapshot"
    dump_site "$site" "$suite_snapshot"
  fi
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

# Every shard gets the tests that together took about as long on develop.
shard() {
  local suite shard
  read -r suite shard <<< "$E2E_SHARD"
  cd "$GITHUB_WORKSPACE/e2e"
  node "$here/shard.mjs" pick "$suite" "$shard" "$HOME/.cache/e2e-timings/$suite.json" > "$RUNNER_TEMP/shard"
}

assets() {
  local name
  for name in ${ASSETS:-}; do
    python3 "$here/artifact.py" "$name" "$RUNNER_TEMP/$name"
    tar -C "$bench/apps/suite" -xzf "$RUNNER_TEMP/$name/$name.tar.gz"
  done | tee "$RUNNER_TEMP/assets.log"
}

# The processes load all of Suite, which takes as long as the site does and needs only its code.
processes() { bash "$here/bench-start.sh"; }

web() { curl --fail --silent --show-error --retry 60 --retry-all-errors --retry-delay 1 --retry-max-time ${WEB_WAIT:-60} "http://$site:8000/api/method/ping" || { curl -s "http://$site:8000/api/method/ping" | head -c 3000; return 1; }; }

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

printf '%s\n' "$HOME/pilot/bin" "$HOME/pilot/.ci/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"
echo "127.0.0.1 $site" | sudo tee -a /etc/hosts > /dev/null
task system
task suite system
task queues system
task frappe_site mdb queues
task suite_site frappe_site suite
task e2e_deps
task mdb system
task browsers e2e_deps
[[ -z "${E2E_SHARD:-}" ]] || task shard e2e_deps
task web processes suite_site
if [[ -n "${ASSETS:-}" ]]; then
  task assets suite
  task warm web assets
fi
if [[ -n "${MEET_E2E_BACKEND:-}" ]]; then source "$here/meet-tasks.sh"; fi
if [[ "${MAIL:-}" == 1 ]]; then source "$here/mail-tasks.sh"; else task processes suite queues; fi
finish
cat "$RUNNER_TEMP/assets.log" 2> /dev/null || true
