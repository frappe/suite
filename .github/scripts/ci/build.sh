#!/usr/bin/env bash
# Build the frontend and pack what a bench needs of it: build.sh <archive>
set -euo pipefail
SUITE_BUILD_MANIFEST=.vite/bundle-budget-manifest.json pnpm build
tar -cf - --exclude='*.map' --exclude=.vite suite/public/frontend suite/public/noise-suppression \
  suite/www/suite.html suite/www/service-worker.js suite/*/content/dist | gzip -1 > "$1"
