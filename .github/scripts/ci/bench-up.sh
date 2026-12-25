#!/usr/bin/env bash
# Bring up this commit's bench with one site at http://suite.localhost:8000, everything in parallel.
#   SITE_CONFIG     JSON merged into the site's config
#   ASSETS          artifacts of the built frontend to unpack; "" for none
#   BUILD           1 to build the frontend here, for the run's other jobs too
#   BROWSERS        Playwright browsers to install
#   WEB_WORKERS     gunicorn processes
#   E2E_SHARD       "<suite directory> <number>/<speed of the first shard>,<speed of the second>..." to list the tests of in $RUNNER_TEMP/shard
#   MAIL            1 for a mail server, with Mailroom and Suite Cloud connected to it
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"
source "$here/bench-lib.sh"
site=suite.localhost
frappe_snapshot="$HOME/.cache/frappe-site"
snapshot="$HOME/.cache/bench-sites"

mdb() { start_mariadb mariadb:10.6 "$snapshot/data"; wait_for_mariadb || { cat "$RUNNER_TEMP/bench-logs/mariadb.log"; return 1; }; }

suite() {
  rm -rf "$bench/apps/suite"
  copy_suite
  cd "$bench"
  uv pip install --quiet --python env/bin/python -e apps/suite
  record_impact
  printf 'frappe\nsuite\n' > sites/apps.txt
  mkdir -p sites/assets
  ln -sfn ../../apps/suite/suite/public sites/assets/suite
}

queues() {
  cd "$bench"
  for service in cache queue; do redis-server "config/redis_$service.conf" --daemonize yes; done
}

# The sites come from a copy of the whole database where the job restored one from the cache.
sites() {
  if [[ -d "$snapshot/data" ]]; then
    cp -a "$snapshot/sites/." "$bench/sites/"
  else
    create_sites
    save_snapshot "${snapshot_files[@]}"
  fi
  merge_site_config "$site" "${SITE_CONFIG:-{\}}"
}

snapshot_files=("$site")
create_sites() {
  frappe_site "$site"
  pilot frappe --site "$site" install-app suite
  create_more_sites
}
create_more_sites() { :; }

# A site with Frappe alone takes longest to make and changes least, so it has a copy of its own.
frappe_site() {
  cd "$bench"
  if [[ -f "$frappe_snapshot/dump.sql" ]]; then
    restore_site "$1" "$frappe_snapshot"
  else
    pilot new-site "$1" --admin-password admin --apps frappe --skip-assets
    rm -rf "$frappe_snapshot"; mkdir -p "$frappe_snapshot"
    dump_site "$1" "$frappe_snapshot"
  fi
}

e2e_deps() {
  local seeded="$HOME/pilot/.ci/e2e"
  cd "$GITHUB_WORKSPACE/e2e"
  # Our runner image has them in place.
  if cmp -s yarn.lock node_modules/.baked; then return; fi
  if cmp -s yarn.lock "$seeded/yarn.lock"; then
    mv "$seeded/node_modules" .
  else
    yarn install --frozen-lockfile --non-interactive
  fi
}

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
  if [[ -n "${E2E_ONLY:-}" ]]; then mkdir -p "$RUNNER_TEMP/timings"; cp "$here/impact/seconds-$suite.json" "$RUNNER_TEMP/timings/$suite.json"
  else python3 "$here/artifact.py" get timings "$RUNNER_TEMP/timings"; fi
  cd "$GITHUB_WORKSPACE/e2e"
  node "$here/shard.mjs" pick "$suite" "$shard" "$RUNNER_TEMP/timings/$suite.json" > "$RUNNER_TEMP/shard"
}

# In the bench's copy of Suite, which then has it in place.
build() {
  cd "$bench/apps/suite"
  bash "$here/install-node-modules.sh"
  bash "$here/share-build.sh"
}

assets() {
  [[ "${BUILD:-}" != 1 ]] || return 0
  local name names="${ASSETS:-}" cached="$HOME/.cache/suite-bundles/bundles.tar.xz"
  if [[ -n "${BUNDLES_FROM_BUILD:-}" && -n "$names" ]]; then
    if [[ -f "$cached" ]]; then tar -C "$bench/apps/suite" -xJf "$cached"; else names="$names bundles"; fi
  fi
  for name in $names; do
    python3 "$here/artifact.py" get "$name" "$RUNNER_TEMP/$name"
    tar -C "$bench/apps/suite" -xzf "$RUNNER_TEMP/$name/$name.tar.gz"
  done | tee "$RUNNER_TEMP/assets.log"
}

# The processes load all of Suite, which takes as long as the site does and needs only its code.
processes() { bash "$here/bench-start.sh"; }

web() { curl --fail --silent --show-error --retry 60 --retry-all-errors --retry-delay 1 --retry-max-time 60 "http://$site:8000/api/method/ping" || { curl -s "http://$site:8000/api/method/ping" | head -c 3000; return 1; }; }

# Each web process fills its caches on its first page, which is slow enough to fail the first tests.
warm() {
  local jar="$RUNNER_TEMP/warm-cookies" origin="http://$site:8000" path
  curl --fail --silent --max-time 60 --output /dev/null --cookie-jar "$jar" --data 'usr=Administrator&pwd=admin' "$origin/api/method/login"
  for _ in {1..6}; do
    for path in /drive /mail /calendar /meet/ /api/suite/account /api/suite/drive/roots; do
      echo "$origin$path"
    done
  done | xargs -P 12 -n 1 curl --silent --max-time 60 --output /dev/null --cookie "$jar" --write-out '%{http_code} %{time_total} %{url}\n' || true
}

printf '%s\n' "$HOME/pilot/bin" "$HOME/pilot/.ci/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"
grep -qw "$site" /etc/hosts || echo "127.0.0.1 $site" | sudo tee -a /etc/hosts > /dev/null
task system
task suite system
task queues system
task mdb system
task e2e_deps
task browsers e2e_deps
[[ -z "${E2E_SHARD:-}" ]] || task shard e2e_deps
site_needs=(mdb queues suite)
process_needs=(suite queues)
if [[ -n "${MEET_E2E_BACKEND:-}" ]]; then source "$here/meet-tasks.sh"; fi
if [[ "${MAIL:-}" == 1 ]]; then source "$here/mail-tasks.sh"; fi
task sites "${site_needs[@]}"
task processes "${process_needs[@]}"
task web processes sites
if [[ -n "${ASSETS:-}" ]]; then
  if [[ "${BUILD:-}" == 1 ]]; then
    task build suite
    task assets build
  else task assets suite; fi
  task warm web assets
fi
finish
cat "$RUNNER_TEMP/assets.log" 2> /dev/null || true
