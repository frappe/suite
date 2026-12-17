#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/pilot/bin:$HOME/.local/bin:$PATH"
cd "$HOME/pilot/benches/frappe-bench"

assets_complete() {
  [[ -d apps/suite/suite/public/frontend ]] \
    && [[ -s apps/suite/suite/www/suite.html ]] \
    && [[ -s apps/suite/suite/www/service-worker.js ]] \
    && [[ -d apps/suite/suite/public/noise-suppression ]] \
    && [[ -s apps/suite/suite/writer/content/dist/checker.cjs ]] \
    && [[ -s apps/suite/suite/sheets/content/dist/checker.cjs ]] \
    && [[ -s apps/suite/suite/slides/content/dist/checker.cjs ]] \
    && [[ -s apps/suite/suite/draw/content/dist/checker.cjs ]]
}

if [[ "${ASSETS_HIT:-}" == "true" ]] && assets_complete; then
  echo "::notice::E2E frontend assets cache HIT — skipping pilot build"
  mkdir -p sites/assets
  ln -sfn ../../apps/suite/suite/public sites/assets/suite
else
  echo "::notice::E2E frontend assets cache MISS — running pilot build --app suite"
  CI=Yes pilot build --app suite
fi
