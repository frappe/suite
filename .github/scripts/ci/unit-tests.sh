#!/usr/bin/env bash
# Run the frontend's unit tests that a change can reach: unit-tests.sh <shard> after changed.sh. EVERY_UNIT=1 if the change can reach any test.
set -euo pipefail
mkdir -p ../../sites frontend/test-results
printf '{"default_site":"localhost","webserver_port":8000,"socketio_port":9000}\n' > ../../sites/common_site_config.json
export VITEST_MAX_WORKERS="${VITEST_MAX_WORKERS:-$(bash .github/scripts/effective-cpus.sh)}"
args=(--project unified --project unified-native --project legacy --project legacy-native --project legacy-node --reporter=dot --reporter=github-actions --shard "$1")
if [[ -n "${UNITS:-}" ]]; then
  mapfile -t files < "$UNITS"
  [[ ${#files[@]} -gt 0 ]] || { echo "No unit test to run"; exit 0; }
  [[ "${files[0]}" == "*" ]] && exec pnpm exec vitest run "${args[@]}"
  pnpm exec vitest run --passWithNoTests "${args[@]}" --reporter=json --outputFile.json="$RUNNER_TEMP/units.json" "${files[@]/#/$PWD/}"
  jq -r '.testResults[] | "UNIT \((.endTime - .startTime) / 1000) \(.name)"' "$RUNNER_TEMP/units.json" | sort -k2 -rn
  exit
fi
[[ "${EVERY_UNIT:-}" != 1 ]] || exec pnpm exec vitest run "${args[@]}"
[[ -s "$RUNNER_TEMP/changed" ]] || { echo "changed.sh listed no change"; exit 1; }
mapfile -t files < <(grep -E '\.(vue|ts|js|mjs)$' "$RUNNER_TEMP/changed" | while IFS= read -r file; do if [[ -f "$file" ]]; then echo "$PWD/$file"; fi; done)
[[ ${#files[@]} -gt 0 ]] || { echo "No changed module can reach a unit test"; exit 0; }
exec pnpm exec vitest related --run --passWithNoTests "${args[@]}" "${files[@]}"
