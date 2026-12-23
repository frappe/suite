#!/usr/bin/env bash
# Cache keys of the installed sites: everything an install reads.
set -euo pipefail
frappe="$(git -C "$HOME/pilot/benches/frappe-bench/apps/frappe" rev-parse --short=12 HEAD)"
scripts="$(git ls-files -s .github/scripts/ci/bench-lib.sh .github/scripts/ci/bench-up.sh | sha256sum | cut -c1-8)"
suite="$(git ls-files -s suite pyproject.toml ':(exclude,glob)suite/**/tests/**' ':(exclude,glob)suite/**/test_*.py' \
  ':(exclude)suite/public' ':(exclude)suite/meet/sfu-server' ':(exclude)suite/meet/recorder-server' | sha256sum | cut -c1-16)"
echo "frappe_site=frappe-site-v1-$frappe-$scripts"
echo "suite_site=suite-site-v1-$frappe-$scripts-$suite"
