#!/usr/bin/env bash
# site-keys.sh [meet]: cache keys of the installed sites, everything an install reads, and of the built frontend, all but what no build reads.
set -euo pipefail
frappe="$(git -C "$HOME/pilot/benches/frappe-bench/apps/frappe" rev-parse --short=12 HEAD 2> /dev/null || true)"
scripts="$(git ls-files -s .github/scripts/ci/bench-lib.sh | sha256sum | cut -c1-8)"
suite="$(git ls-files -s suite pyproject.toml ':(exclude,glob)suite/**/tests/**' ':(exclude,glob)suite/**/test_*.py' \
  ':(exclude)suite/public' ':(exclude)suite/meet/sfu-server' ':(exclude)suite/meet/recorder-server' | sha256sum | cut -c1-16)"
echo "flock=flock-v1-$(uname -m)-$(git ls-files -s .github/scripts/ci/meet-tasks.sh | sha256sum | cut -c1-16)"
echo "mariadb=mariadb-v1-10.6-$(uname -m)-$scripts"
echo "frappe_site=frappe-site-v1-$frappe-$scripts"
echo "sites=bench-sites-v1-${1:-suite}-$(uname -m)-$frappe-$scripts-$suite"
echo "sqlite_site=sqlite-site-v2-$frappe-$suite"
echo "bundles=bundles-v1-$(git ls-files -s frontend package.json pnpm-lock.yaml pnpm-workspace.yaml 'vite*.config.ts' 'tsconfig*.json' \
  scripts 'suite/*/content/converter-version.json' ':(exclude,glob)frontend/**/*.test.*' | sha256sum | cut -c1-16)"
echo "assets=assets-v1-$(git ls-files -s ':(exclude).github' ':(exclude)e2e' ':(exclude)specs' ':(exclude)wayfinder' ':(exclude)realtime' \
  ':(exclude,glob)**/*.py' ':(exclude,glob)**/*.md' ':(exclude,glob)**/*.test.*' .github/scripts/ci/build.sh | sha256sum | cut -c1-16)"
