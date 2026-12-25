#!/usr/bin/env bash
# site-keys.sh [meet]: cache keys of the installed sites, everything an install reads, and of what the backend tests start from.
set -euo pipefail
frappe="$(git -C "$HOME/pilot/benches/frappe-bench/apps/frappe" rev-parse --short=12 HEAD 2> /dev/null || true)"
scripts="$(git ls-files -s .github/scripts/ci/bench-lib.sh | sha256sum | cut -c1-8)"
# An installed site holds what these files declare, seed or create by hand. The rest of the code runs on it as it is; that
# all of it still installs is for backend-checks.sh to say, which makes a site every time.
by_hand='(CREATE|ALTER) (TABLE|INDEX|UNIQUE)|add_index|add_unique|def (turn_on|ensure_tables|on_doctype_update|seed_|after_install)'
mapfile -t declaring < <(git grep -lE "$by_hand" -- ':(glob)suite/**/*.py' ':(exclude,glob)suite/**/test*')
suite="$(git ls-files -s pyproject.toml suite/hooks.py suite/patches.txt suite/modules.txt ':(glob)suite/**/*.json' "${declaring[@]}" \
  ':(exclude)suite/public' ':(exclude,glob)suite/**/tests/**' | sha256sum | cut -c1-16)"
echo "flock=flock-v1-$(uname -m)-$(git ls-files -s .github/scripts/ci/{meet-tasks.sh,keep-packages.mjs} | sha256sum | cut -c1-16)"
echo "mariadb=mariadb-v1-10.6-$(uname -m)-$scripts"
echo "frappe_site=frappe-site-v1-$frappe-$scripts"
echo "sites=bench-sites-v1-${1:-suite}-$(uname -m)-$frappe-$scripts-$suite"
echo "sqlite_site=sqlite-site-v2-$frappe-$suite"
echo "exact_bundles=bundles-v2-$(node "$(dirname "$0")/impact/bundle-files.mjs" | xargs -d '\n' git ls-files -s -- | sha256sum | cut -c1-16)"
echo "bundles=bundles-v1-$(git ls-files -s frontend package.json pnpm-lock.yaml pnpm-workspace.yaml 'vite*.config.ts' 'tsconfig*.json' \
  scripts 'suite/*/content/converter-version.json' ':(exclude,glob)frontend/**/*.test.*' | sha256sum | cut -c1-16)"
