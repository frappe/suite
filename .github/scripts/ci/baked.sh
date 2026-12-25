#!/usr/bin/env bash
# site-keys.sh | baked.sh: put what the runner image already has in place of the caches, and pass on the keys of the rest.
set -euo pipefail
declare -A paths=([frappe_site]="$HOME/.cache/frappe-site" [sites]="$HOME/.cache/bench-sites" [sqlite_site]="$HOME/.cache/suite-sqlite-site"
  [exact_bundles]="$HOME/.cache/suite-bundles" [flock]="$HOME/flock")
mkdir -p "$HOME/.cache"
while IFS='=' read -r name key; do
  if [[ "$name" == mariadb && -d "$HOME/pilot/.ci/mariadb" ]]; then echo "The image has $key" >&2
  elif [[ -n "${paths[$name]:-}" && -d "/opt/ci/cache/$key" ]]; then
    rm -rf "${paths[$name]}"
    ln -s "/opt/ci/cache/$key" "${paths[$name]}"
    echo "The image has $key" >&2
  else echo "$name=$key"; fi
done
