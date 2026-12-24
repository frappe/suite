#!/usr/bin/env bash
# How long each test took on develop decides which shard of a pull request runs it: collect-timings.sh <directory> adds the
# newest results of the runs on develop to the timings there.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
mkdir -p "$1"
work="$(mktemp -d)"

# newest <artifact>: unpack the last one from develop, if one is still kept.
newest() {
  local id
  id="$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$1&per_page=100" \
    --jq "[.artifacts[] | select(.workflow_run.head_branch == \"${TIMINGS_BRANCH:-ci/fast-pr-hosted}\" and (.expired | not))] | max_by(.created_at) | .id // empty")"
  [[ -n "$id" ]] || { echo "No $1"; return 0; }
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > "$work/$1.zip"
  unzip -q "$work/$1.zip" -d "$work/$1"
}

while read -r suite artifact; do
  newest "$artifact"
  results="$(find "$work/$artifact" -name results.xml 2> /dev/null | head -1 || true)"
  [[ -n "$results" ]] || continue
  node "$here/shard.mjs" merge "$1/$suite.json" "$results" > "$work/merged.json"
  mv "$work/merged.json" "$1/$suite.json"
done <<'SUITES'
unified-frontend unified-e2e-junit
drive-backed-apps drive-backed-apps-junit
meet meet-junit-flock
SUITES
newest suite-backend-evidence
timings="$(find "$work/suite-backend-evidence" -name timings.json 2> /dev/null | head -1 || true)"
[[ -z "$timings" ]] || cp "$timings" "$1/backend.json"
wc -c "$1"/*.json
