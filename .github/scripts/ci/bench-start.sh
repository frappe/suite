#!/usr/bin/env bash
# Start the bench's processes with the production web server, which runs one process per worker.
# `pilot start` runs the development server: one Python process for every page, asset and API call.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/bench-lib.sh"
web_workers="${WEB_WORKERS:-4}"
logs="$RUNNER_TEMP/bench-logs"; mkdir -p "$logs"
cd "$bench"
# Importing Suite before the workers fork spares each of them a fifth of its CPU time.
cat > "$RUNNER_TEMP/ci_wsgi.py" <<'PY'
import contextlib
import importlib
import pkgutil

import frappe.app
import suite

for module in pkgutil.walk_packages(suite.__path__, "suite.", onerror=lambda name: None):
    if ".test" not in module.name and ".patches" not in module.name:
        with contextlib.suppress(Exception):
            importlib.import_module(module.name)

frappe.app._sites_path = "."
application = frappe.app.application_with_statics()
PY
cd sites
export PYTHONUNBUFFERED=1
node "$here/front.mjs" 8000 8001 "$bench/sites/assets" > "$logs/front.log" 2>&1 &
PYTHONPATH="$RUNNER_TEMP" ../env/bin/gunicorn --bind 127.0.0.1:8001 --workers "$web_workers" --threads 8 \
  --worker-class gthread --timeout 120 --preload ci_wsgi:application > "$logs/web.log" 2>&1 &
# Socket.IO drops a site's namespace when its last socket leaves, also while a page is still signing in to it, and that page
# then never hears an event. Tests that end beside others make that common.
sed -i 's/cleanupEmptyChildNamespaces: true/cleanupEmptyChildNamespaces: false/' ../apps/frappe/realtime/index.js
node ../apps/frappe/socketio.js > "$logs/socketio.log" 2>&1 &
for n in 1 2 3 4; do
  ../env/bin/python -m frappe.utils.bench_helper frappe worker --queue short,default,long > "$logs/worker-$n.log" 2>&1 &
done

# A suite signs every test in as the same few users, so together they pass the per-user limits.
cache_url="$(jq -r .redis_cache common_site_config.json)"
(while sleep 10; do
  redis-cli -u "$cache_url" --scan --pattern '*rl:suite.*' | xargs -r redis-cli -u "$cache_url" del > /dev/null
done) &
