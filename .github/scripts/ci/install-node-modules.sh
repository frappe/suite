#!/usr/bin/env bash
# Install the frontend's packages. The runner images carry a corepack pnpm that asks before it downloads.
# install-node-modules.sh where: print where our runner image has the ones of this lockfile.
set -euo pipefail
baked="/opt/ci/modules/$(cat pnpm-lock.yaml pnpm-workspace.yaml | sha256sum | cut -c1-16)"
if [[ "${1:-}" == where ]]; then echo "$baked"; exit; fi
if [[ -d "$baked" && "$PWD" == "$HOME/_work/suite/suite" ]]; then
  ln -sfn "$baked/node_modules" node_modules
  cp -a "$baked/collab-client" frontend/packages/collab-client/node_modules
  # Before every script pnpm would install again, because the packages are behind a link.
  echo "pnpm_config_verify_deps_before_run=false" >> "$GITHUB_ENV"
  exit
fi
version="$(jq -r .devEngines.packageManager.version package.json)"
[[ "$(command -v pnpm > /dev/null && COREPACK_ENABLE_STRICT=0 pnpm --version 2> /dev/null || true)" == "$version" ]] || npm install --global --force --silent "pnpm@$version"
pnpm install --frozen-lockfile
