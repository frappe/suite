#!/usr/bin/env bash
# Install the frontend's packages. The runner images carry a corepack pnpm that asks before it downloads.
set -euo pipefail
version="$(jq -r .devEngines.packageManager.version package.json)"
[[ "$(command -v pnpm > /dev/null && COREPACK_ENABLE_STRICT=0 pnpm --version 2> /dev/null || true)" == "$version" ]] || npm install --global --force --silent "pnpm@$version"
pnpm install --frozen-lockfile
