#!/usr/bin/env bash
# Build the bench that GitHub's runners restore, as our own runners' image has it: Pilot, a bench with Frappe,
# the Python packages Suite needs, the E2E suites' packages and browsers, and the system packages Pilot installs. Everything lands in ~/pilot.
set -euo pipefail
pilot_version=v1.0.0-rc.5
here="$(dirname "$(readlink -f "$0")")"
source "$here/bench-lib.sh"

packages() { dpkg-query -W -f '${Package}\n' | sort; }
packages > /tmp/packages-before
curl -fsSL https://raw.githubusercontent.com/frappe/pilot/develop/install.sh | sh -s -- --ci --version "$pilot_version"
packages > /tmp/packages-after

export UV_PYTHON_INSTALL_DIR="$HOME/pilot/.uv-python"
start_mariadb mariadb:10.6
wait_for_mariadb
pilot new frappe-bench --frappe-branch develop
for setting in \
  "admin_allow_site_to_pilot_communication false" "mariadb_existing true" "mariadb_host 127.0.0.1" "mariadb_port 3306" \
  "mariadb_admin_user root" "mariadb_password root" "watch_apps_js false" "lite_mode_enabled false" "reload_python false"; do
  read -r key value <<< "$setting"
  pilot -b frappe-bench set-bench-config "$key" "$value"
done
pilot -b frappe-bench init

cd "$bench"
uv pip install --quiet --python env/bin/python -e "apps/frappe[test]" "mypy~=2.4" -e "$GITHUB_WORKSPACE"
uv pip uninstall --quiet --python env/bin/python suite

# Nothing here builds Frappe's frontend, so of its packages only the realtime server's stay.
node - apps/frappe/node_modules <<'JS'
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(process.argv[2])
const kept = new Set()
const queue = ['socket.io', '@redis/client', 'cookie']
while (queue.length) {
  const name = queue.pop()
  const manifest = path.join(root, name, 'package.json')
  if (kept.has(name) || !fs.existsSync(manifest)) continue
  kept.add(name)
  queue.push(...Object.keys(JSON.parse(fs.readFileSync(manifest, 'utf8')).dependencies ?? {}))
}
for (const entry of fs.readdirSync(root)) {
  const names = entry.startsWith('@') ? fs.readdirSync(path.join(root, entry)).map((name) => `${entry}/${name}`) : [entry]
  for (const name of names) if (!kept.has(name)) fs.rmSync(path.join(root, name), { recursive: true })
}
JS

mkdir -p "$HOME/pilot/.ci/bin"
e2e="$HOME/pilot/.ci/e2e"; mkdir -p "$e2e"
cp "$GITHUB_WORKSPACE"/e2e/{package.json,yarn.lock} "$e2e/"
export PLAYWRIGHT_BROWSERS_PATH="$HOME/pilot/.ci/browsers"
(cd "$e2e" && yarn install --frozen-lockfile --non-interactive)
# Only Meet's jobs run on x86, and they use Firefox and the Chrome of GitHub's image.
if [[ "$(uname -m)" == x86_64 ]]; then (cd "$e2e" && yarn -s playwright install firefox)
else (cd "$e2e" && yarn -s playwright install chromium --only-shell); fi
rm -rf "$HOME/.cache/yarn"
cp "$(command -v uv)" "$HOME/pilot/.ci/bin/"
comm -13 /tmp/packages-before /tmp/packages-after | xargs -r dpkg -L | sort -u | grep -vE '^/usr/share/(doc|man|locale)|^/\.$' \
  | while IFS= read -r file; do if [[ -f "$file" || -L "$file" ]]; then echo "${file#/}"; fi; done > /tmp/system-files
sudo tar -C / --zstd -cf "$HOME/pilot/.ci/system.tar.zst" -T /tmp/system-files
sudo chown "$(id -u)" "$HOME/pilot/.ci/system.tar.zst"
rm -rf "$HOME/pilot/.uv-cache" "$bench/logs"/*
du -h --max-depth=2 "$HOME/pilot" | sort -h | tail -12
du -h --max-depth=2 "$bench/env/lib" "$bench/apps" 2>/dev/null | sort -h | tail -8
du -sh "$bench"/env/lib/python*/site-packages/* | sort -h | tail -12
