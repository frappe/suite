#!/usr/bin/env bash
set -euo pipefail
# Pilot clones the app with --skip-assets; tests use this clone, not the Actions checkout.
# The differential test also imports Yjs directly from node_modules.
pnpm install --frozen-lockfile
bundles_present() {
  local bundle
  for bundle in suite/{writer,sheets,slides}/content/dist/{checker,converter}.cjs; do
    [[ -s "$bundle" ]] || return 1
  done
}

if [[ ${BUNDLES_CACHED:-} == true ]] && bundles_present; then
  echo "Using cached backend content bundles"
  exit 0
fi

pnpm exec vite build --config vite.checker.config.ts
pnpm exec vite build --config vite.checker.config.ts --mode converter
pnpm exec vite build --config vite.sheets-checker.config.ts
pnpm exec vite build --config vite.sheets-checker.config.ts --mode converter
pnpm exec vite build --config vite.slides-checker.config.ts
pnpm exec vite build --config vite.slides-checker.config.ts --mode converter
