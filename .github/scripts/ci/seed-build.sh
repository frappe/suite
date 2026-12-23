#!/usr/bin/env bash
# Build the bench seed: Pilot, Frappe, Suite's Python dependencies, the system packages they need
# and installed sites. Jobs restore it instead of building a bench.
set -euo pipefail

pilot_version=v1.0.0-rc.5
seed="$HOME/pilot"
export PATH="$seed/bin:$HOME/.local/bin:$PATH"
export UV_PYTHON_INSTALL_DIR="$seed/.uv-python"
bench="$seed/benches/frappe-bench"

dpkg-query -W -f '${Package}\n' | sort > /tmp/packages-before
curl -fsSL https://raw.githubusercontent.com/frappe/pilot/develop/install.sh | sh -s -- --ci --version "$pilot_version"
dpkg-query -W -f '${Package}\n' | sort > /tmp/packages-after

source "$(dirname "$0")/bench-lib.sh"
start_mariadb
wait_for_mariadb

pilot new frappe-bench --frappe-branch develop
for setting in \
  "admin_allow_site_to_pilot_communication false" "mariadb_existing true" "mariadb_host 127.0.0.1" \
  "mariadb_port 3306" "mariadb_admin_user root" "mariadb_password root" "watch_apps_js false" \
  "lite_mode_enabled false" "reload_python false"; do
  read -r key value <<< "$setting"
  pilot -b frappe-bench set-bench-config "$key" "$value"
done
pilot -b frappe-bench init
cd "$bench"
uv pip install --quiet --python env/bin/python -e "apps/frappe[test]" "mypy~=2.4"
CI=Yes pilot get-app "$GITHUB_WORKSPACE" --branch "$(git -C "$GITHUB_WORKSPACE" rev-parse HEAD)" --skip-assets

mkdir -p "$seed/.ci"
comm -13 /tmp/packages-before /tmp/packages-after | xargs dpkg -L | sort -u \
  | grep -vE '^/usr/share/(doc|man|locale)|^/\.$' > /tmp/overlay-files
while IFS= read -r file; do
  if [[ -f "$file" || -L "$file" ]]; then echo "${file#/}"; fi
done < /tmp/overlay-files > /tmp/overlay-list
sudo tar -C / --zstd -cf "$seed/.ci/system.tar.zst" -T /tmp/overlay-list
sudo chown "$(id -u)" "$seed/.ci/system.tar.zst"
git -C apps/frappe rev-parse HEAD > "$seed/.ci/frappe-sha"

du -sh "$seed" "$seed"/* "$seed"/.??* "$bench"/* "$bench"/apps/* 2>/dev/null | sort -h | tail -30
du -h --max-depth=2 "$bench/apps/frappe" | sort -h | tail -15
