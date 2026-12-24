# Flock, the media server Meet's E2E suite calls through, as extra tasks for bench-up.sh.
flock="$HOME/flock"
flock_ref=d3052f819fe3b794dfa75ab20a1ac350a3527e2c
media_ip="$(hostname -I | awk '{print $1}')"
logs="$RUNNER_TEMP/bench-logs"; mkdir -p "$logs"

wait_url() { curl --fail --silent --show-error --output /dev/null --retry 60 --retry-all-errors --retry-delay 1 --retry-max-time 60 "$1"; }

# The build comes from the cache where the job restored one.
flock_build() {
  [[ ! -f "$flock/packages/server/dist/index.js" ]] || return 0
  git init --quiet "$flock"
  cd "$flock"
  git fetch --quiet --depth 1 https://github.com/frappe/flock "$flock_ref"
  git checkout --quiet FETCH_HEAD
  # Two yarns that fill one cache at once corrupt it.
  export YARN_CACHE_FOLDER="$RUNNER_TEMP/flock-yarn"
  yarn install --frozen-lockfile --non-interactive --ignore-engines --ignore-scripts
  ./scripts/fetch-mediasoup.sh
  yarn --ignore-engines build
  # The server needs a tenth of what builds it, and our box's link is slow.
  node "$here/keep-packages.mjs" node_modules @flock/server
  find node_modules/mediasoup/worker -mindepth 1 -maxdepth 1 ! -name out -exec rm -rf {} +
  rm -rf .git
}

# Flock's control plane is a Frappe app, so it runs as a second site of this bench.
export FLOCK_DATA_DIR="$bench/sites/flock-data" FRAPPE_SITE=control.localhost FLOCK_RECORDING_REALM=default FLOCK_CONTROL_REUSE_SESSION=1
flock_app() {
  cd "$bench"
  uv pip install --quiet --python env/bin/python -e "$flock/apps/flock_control"
  ln -sfn "$flock/apps/flock_control" apps/flock_control
  printf 'frappe\nsuite\nflock_control\n' > sites/apps.txt
}

create_more_sites() {
  frappe_site control.localhost
  pilot frappe --site control.localhost install-app flock_control
  mkdir -p "$FLOCK_DATA_DIR"
  pilot frappe --site control.localhost execute flock_control.bootstrap.run
}
snapshot_files+=(control.localhost flock-data)

flock_control() {
  cd "$bench"
  nohup env/bin/gunicorn --chdir sites --config "$flock/apps/flock_control/flock_control/gunicorn_conf.py" \
    --workers 4 --timeout 30 --bind 127.0.0.1:8020 flock_control.api:application > "$logs/flock-control.log" 2>&1 &
}

flock_gateway() {
  cd "$flock"
  CONTROL_URL=http://127.0.0.1:8020 SERVER_PORT=7880 RTC_LISTEN_IP="$media_ip" RTC_ANNOUNCED_IP="$media_ip" \
    MEDIASOUP_WORKER_BIN="$flock/node_modules/mediasoup/worker/out/Release/mediasoup-worker" \
    nohup node packages/server/dist/index.js > "$logs/flock-gateway.log" 2>&1 &
  if ! timeout 40 bash -c 'until curl -sf http://127.0.0.1:7880/health | grep -q "\"ready\":true"; do sleep 0.5; done'; then
    tail -n 50 "$logs/flock-gateway.log" "$logs/flock-control.log"
    return 1
  fi
  cd "$bench"
  pilot frappe --site "$site" execute suite.meet.api.test_helpers.configure_flock_backend \
    --kwargs "$(jq -c '{flock_url: "http://127.0.0.1:7880", flock_project: .id, flock_secret: .secret}' "$FLOCK_DATA_DIR/backend-alpha.json")"
}

firefox_libraries() {
  local firefox
  firefox="$(dirname "$(find "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" -name libxul.so | head -1)")"
  LD_LIBRARY_PATH="$firefox" ldd "$firefox/libxul.so" | grep "not found" || return 0
  cd "$GITHUB_WORKSPACE/e2e"
  yarn -s playwright install-deps firefox
}

task firefox_libraries browsers
task flock_build
task flock_app flock_build suite
site_needs+=(flock_app)
task flock_control sites
task flock_gateway flock_control
