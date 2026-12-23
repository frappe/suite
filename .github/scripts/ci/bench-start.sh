#!/usr/bin/env bash
# Start the bench's processes with the production web server, which runs one process per worker.
# `pilot start` runs the development server: one Python process for every page, asset and API call.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/bench-lib.sh"
web_workers="${WEB_WORKERS:-4}"
logs="$RUNNER_TEMP/bench-logs"; mkdir -p "$logs"
cd "$bench"
cat > "$RUNNER_TEMP/ci_wsgi.py" <<'PY'
import frappe.app

frappe.app._sites_path = "."
application = frappe.app.application_with_statics()
PY
cd sites
export PYTHONUNBUFFERED=1
web_port=8000
if [[ "${FRONT:-1}" == 1 ]]; then
  web_port=8001
  node "$here/front.mjs" 8000 "$web_port" "$bench/sites/assets" > "$logs/front.log" 2>&1 &
fi
if [[ "${WEB_SERVER:-gunicorn}" == gunicorn ]]; then
  spy=(); [[ -z "${PYSPY:-}" ]] || spy=("$(command -v uvx)" py-spy record --subprocesses --rate 50 --duration 42 --format raw --output "$logs/web.folded" --)
  PYTHONPATH="$RUNNER_TEMP" "${spy[@]}" ../env/bin/python ../env/bin/gunicorn --bind "127.0.0.1:$web_port" --workers "$web_workers" --threads 8 \
    --worker-class gthread --timeout 120 --preload ci_wsgi:application > "$logs/web.log" 2>&1 &
else
  DEV_SERVER=1 ../env/bin/python -m frappe.utils.bench_helper frappe serve --port 8000 --noreload > "$logs/web.log" 2>&1 &
fi
node ../apps/frappe/socketio.js > "$logs/socketio.log" 2>&1 &
for n in 1 2 3 4; do
  ../env/bin/python -m frappe.utils.bench_helper frappe worker --queue short,default,long > "$logs/worker-$n.log" 2>&1 &
done

# A suite signs every test in as the same few users, so together they pass the per-user limits.
cache_url="$(jq -r .redis_cache common_site_config.json)"
(while sleep 10; do
  redis-cli -u "$cache_url" --scan --pattern '*rl:suite.*' | xargs -r redis-cli -u "$cache_url" del > /dev/null
done) &
