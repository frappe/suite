#!/usr/bin/env bash
# What the backend tests do not say, on the bench that backend.sh brought up: that the code types, that it installs on a
# new site, that its contracts are the ones committed, and that its reader of Yjs agrees with Yjs.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"
source "$here/bench-lib.sh"
site=install_site

mypy() { cd "$bench/apps/suite"; ../../env/bin/mypy; }

install() { cd "$bench"; pilot new-site "$site" --admin-password admin --apps frappe suite --skip-assets; }

contracts() {
  cd "$bench"
  pilot frappe --site "$site" execute suite.composition.contract.write_all
  git -C apps/suite diff --exit-code --stat -- ':(glob)frontend/src/**/contract.json'
}

yjs() {
  cd "$bench"
  ./env/bin/python apps/suite/suite/content/tests/differential/compact.py "$RUNNER_TEMP/compacted.json"
  node apps/suite/suite/content/tests/differential/judge.cjs "$RUNNER_TEMP/compacted.json"
}

install_and_contracts() { install; contracts; }

# The shards of the tests share these out: backend-checks.sh <number>/<count>
checks=(install_and_contracts mypy yjs)
for i in "${!checks[@]}"; do
  if ((i % ${1#*/} == ${1%/*} - 1)); then task "${checks[i]}"; fi
done
finish
