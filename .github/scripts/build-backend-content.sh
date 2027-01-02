#!/usr/bin/env bash
set -euo pipefail
# Pilot clones the app with --skip-assets; tests use this clone, not the Actions checkout.
# The differential test also imports Yjs directly from node_modules.
bundles_present() {
  local bundle
  for bundle in suite/{writer,sheets,slides,draw}/content/dist/{checker,converter}.cjs; do
    [[ -s "$bundle" ]] || return 1
  done
}

if [[ ${BUNDLES_CACHED:-} == true ]] && bundles_present; then
  if [[ ${SKIP_PNPM_WHEN_CACHED:-} != 1 ]]; then
    pnpm install --frozen-lockfile --filter '!@suite/e2e'
  fi
  echo "Using cached backend content bundles"
  exit 0
fi

pnpm install --frozen-lockfile --filter '!@suite/e2e'
pnpm run build:content
