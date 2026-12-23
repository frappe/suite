#!/usr/bin/env bash
# Cache keys of the installed sites: everything an install reads.
set -euo pipefail
frappe="$(git -C "$HOME/pilot/benches/frappe-bench/apps/frappe" rev-parse --short=12 HEAD)"
scripts="$(git ls-files -s .github/scripts/ci/bench-lib.sh | sha256sum | cut -c1-8)"
suite="$(git ls-files -s suite pyproject.toml ':(exclude,glob)suite/**/tests/**' ':(exclude,glob)suite/**/test_*.py' \
  ':(exclude)suite/public' ':(exclude)suite/meet/sfu-server' ':(exclude)suite/meet/recorder-server' | sha256sum | cut -c1-16)"
echo "frappe_site=frappe-site-v1-$frappe-$scripts"
echo "suite_site=suite-site-v1-$frappe-$scripts-$suite"
echo "sqlite_site=sqlite-site-v1-$frappe-$suite"
echo "bundles=bundles-v1-$(git ls-files -s frontend package.json pnpm-lock.yaml pnpm-workspace.yaml 'vite*.config.ts' 'tsconfig*.json' \
  scripts 'suite/*/content/converter-version.json' ':(exclude,glob)frontend/**/*.test.*' | sha256sum | cut -c1-16)"
