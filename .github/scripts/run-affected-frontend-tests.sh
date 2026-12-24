#!/usr/bin/env bash
# Run the frontend tests that a pull request can reach.
#
# Usage: run-affected-frontend-tests.sh <base> <head>
set -euo pipefail

changed="$(bash .github/scripts/pr-changed-files.sh "$1" "$2")"
tests=(--project unified --project unified-native --project legacy --project legacy-native --project legacy-node
  --reporter=dot --reporter=github-actions)

# Vitest follows imports, so a change to any other file (config, packages, fixtures) runs every test.
outside_imports='^(frontend/src/test/|package\.json|pnpm-|[^/]+\.(ts|js|json)$|\.github/(scripts/|workflows/suite-ci\.yml)|(frontend|suite)/(?!.*\.(vue|ts|js|mjs|md|py|html)$)(?!.*/(doctype|workspace|report|locale)/))'
if grep -Pq "$outside_imports" <<< "$changed"; then
  exec pnpm exec vitest run "${tests[@]}"
fi

files=()
while IFS= read -r file; do
  if [[ -f "$file" ]]; then files+=("$PWD/$file"); fi
done < <(grep -E '\.(vue|ts|js|mjs)$' <<< "$changed")
if [[ ${#files[@]} -eq 0 ]]; then
  echo "No changed file can reach a frontend test"
  exit 0
fi
exec pnpm exec vitest related --run --passWithNoTests "${tests[@]}" "${files[@]}"
