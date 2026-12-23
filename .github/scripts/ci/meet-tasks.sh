# The media servers Meet's E2E suite needs, as extra tasks for bench-up.sh. MEET_E2E_BACKEND: sfu or flock.
flock="$HOME/flock"
flock_ref=d3052f819fe3b794dfa75ab20a1ac350a3527e2c
media_ip="$(hostname -I | awk '{print $1}')"
logs="$RUNNER_TEMP/bench-logs"; mkdir -p "$logs"

wait_url() { curl --fail --silent --show-error --output /dev/null --retry 60 --retry-all-errors --retry-delay 1 --retry-max-time 60 "$1"; }

sfu() {
  cd "$GITHUB_WORKSPACE/suite/meet/sfu-server"
  yarn install --frozen-lockfile --non-interactive
  yarn build
  NODE_ENV=development PORT=3000 HOST=0.0.0.0 JWT_SECRET=e2e-test-secret-key-12345 MEDIASOUP_NUM_WORKERS=2 \
    SOCKET_PING_INTERVAL=1000 SOCKET_PING_TIMEOUT=3000 WEBRTC_LISTEN_IP="$media_ip" WEBRTC_ANNOUNCED_IP="$media_ip" \
    nohup yarn start > "$logs/sfu.log" 2>&1 &
  wait_url http://127.0.0.1:3000/health
}

flock_source() {
  git init --quiet "$flock"
  cd "$flock"
  git fetch --quiet --depth 1 https://github.com/frappe/flock "$flock_ref"
  git checkout --quiet FETCH_HEAD
}

flock_server() {
  cd "$flock"
  yarn install --frozen-lockfile --non-interactive --ignore-engines --ignore-scripts
  ./scripts/fetch-mediasoup.sh
  yarn --ignore-engines build
}

# Flock's control plane is a Frappe app, so it runs as a second site of this bench.
flock_control() {
  cd "$bench"
  uv pip install --quiet --python env/bin/python -e "$flock/apps/flock_control"
  printf 'frappe\nsuite\nflock_control\n' > sites/apps.txt
  ln -sfn "$flock/apps/flock_control" apps/flock_control
  restore_site control.localhost "$snapshot"
  pilot frappe --site control.localhost install-app flock_control
  export FLOCK_DATA_DIR="$flock/.dev/data" FRAPPE_SITE=control.localhost FLOCK_RECORDING_REALM=default FLOCK_CONTROL_REUSE_SESSION=1
  mkdir -p "$FLOCK_DATA_DIR"
  pilot frappe --site control.localhost execute flock_control.bootstrap.run
  nohup env/bin/gunicorn --chdir sites --config "$flock/apps/flock_control/flock_control/gunicorn_conf.py" \
    --workers 4 --timeout 30 --bind 127.0.0.1:8020 flock_control.api:application > "$logs/flock-control.log" 2>&1 &
}

flock_gateway() {
  cd "$flock"
  FLOCK_DATA_DIR="$flock/.dev/data" CONTROL_URL=http://127.0.0.1:8020 SERVER_PORT=7880 RTC_LISTEN_IP="$media_ip" RTC_ANNOUNCED_IP="$media_ip" \
    MEDIASOUP_WORKER_BIN="$flock/node_modules/mediasoup/worker/out/Release/mediasoup-worker" \
    nohup node packages/server/dist/index.js > "$logs/flock-gateway.log" 2>&1 &
  if ! timeout 40 bash -c 'until curl -sf http://127.0.0.1:7880/health | grep -q "\"ready\":true"; do sleep 0.5; done'; then
    tail -n 50 "$logs/flock-gateway.log" "$logs/flock-control.log"
    return 1
  fi
  cd "$bench"
  pilot frappe --site "$site" execute suite.meet.api.test_helpers.configure_flock_backend \
    --kwargs "$(jq -c '{flock_url: "http://127.0.0.1:7880", flock_project: .id, flock_secret: .secret}' "$flock/.dev/data/backend-alpha.json")"
}

firefox_libraries() { cd "$GITHUB_WORKSPACE/e2e"; yarn -s playwright install-deps firefox; }

task sfu
task firefox_libraries e2e_deps
if [[ "$MEET_E2E_BACKEND" == flock ]]; then
  task flock_source
  task flock_server flock_source
  task flock_control flock_source suite_site
  task flock_gateway flock_server flock_control
fi
