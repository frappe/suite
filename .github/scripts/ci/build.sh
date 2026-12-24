#!/usr/bin/env bash
# Build the frontend and pack what a bench needs of it into a directory: build.sh <directory>
#   assets.tar.gz   everything but the noise filter
#   noise.tar.gz    the noise filter, a third of the bytes, which only calls load
set -euo pipefail
SUITE_SOURCEMAP=0 SUITE_BUILD_MANIFEST=.vite/bundle-budget-manifest.json pnpm build
mkdir -p "$1"
tar -czf "$1/noise.tar.gz" suite/public/noise-suppression & noise=$!
tar -cf - --exclude=.vite suite/public/frontend suite/www/suite.html suite/www/service-worker.js suite/*/content/dist \
  | gzip -1 > "$1/assets.tar.gz"
wait $noise
