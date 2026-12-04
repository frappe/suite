#!/usr/bin/env bash
set -euo pipefail
# Pilot clones the app with --skip-assets; tests use this clone, not the Actions checkout.
pnpm install --frozen-lockfile
pnpm exec vite build --config vite.checker.config.ts
pnpm exec vite build --config vite.checker.config.ts --mode converter
pnpm exec vite build --config vite.sheets-checker.config.ts
pnpm exec vite build --config vite.sheets-checker.config.ts --mode converter
pnpm exec vite build --config vite.slides-checker.config.ts
pnpm exec vite build --config vite.slides-checker.config.ts --mode converter
