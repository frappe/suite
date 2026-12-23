#!/usr/bin/env bash
# Run the frontend's unit tests: on a pull request the ones its change can reach. unit-tests.sh [shard]
set -euo pipefail
changed="$RUNNER_TEMP/changed"
mkdir -p ../../sites frontend/test-results
printf '{"default_site":"localhost","webserver_port":8000,"socketio_port":9000}\n' > ../../sites/common_site_config.json
export VITEST_MAX_WORKERS="${VITEST_MAX_WORKERS:-$(bash .github/scripts/effective-cpus.sh)}"
args=(--project unified --project unified-native --project legacy --project legacy-native --project legacy-node --reporter=dot --reporter=github-actions)
[[ -z "${1:-}" ]] || args+=(--shard "$1")

# A change outside the module graph can reach any test: configuration, packages, fixtures, files that tests read.
outside_graph() {
  grep -E '^(frontend/|suite/|package\.json$|pnpm-|[^/]+\.(ts|js|json)$|\.github/(scripts/ci/|workflows/pr))' "$changed" \
    | grep -Ev '^(frontend|suite)/.*\.(vue|ts|js|mjs|md|py|html)$|^suite/.*/(doctype|workspace|report|locale)/' \
    || grep '^frontend/src/test/' "$changed"
}
if outside_graph; then
  echo "These can reach any test, so all run"
  exec pnpm exec vitest run "${args[@]}"
fi
mapfile -t files < <(grep -E '\.(vue|ts|js|mjs)$' "$changed" | while IFS= read -r file; do if [[ -f "$file" ]]; then echo "$PWD/$file"; fi; done)
[[ ${#files[@]} -gt 0 ]] || { echo "No changed module can reach a unit test"; exit 0; }
exec pnpm exec vitest related --run "${args[@]}" "${files[@]}"
