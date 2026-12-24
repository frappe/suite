#!/usr/bin/env bash
# changed.sh <area>...: list the change's files in $RUNNER_TEMP/changed and answer run=1 if one of them is in an area.
# Only a pull request picks its checks this way; every other event runs them all.
set -euo pipefail
changed="$RUNNER_TEMP/changed"
app_shell='frontend/index\.html|frontend/src/(boot|router|shell|platform|components|composables|utils|stores|assets|api|composition)/|frontend/src/[^/]+$|frontend/src/apps/registry\.ts|suite/(api|suite_core|utils|platform)/|suite/www/suite\.py|suite/hooks\.py|(tailwind|postcss|vite)\.config\.[jt]s|tsconfig[^/]*\.json|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|pyproject\.toml|e2e/(shared/|package\.json|yarn\.lock|tsconfig\.json)'
pipeline='\.github/(scripts/|workflows/pr\.yml)'

pattern() {
  case "$1" in
    frontend) echo '.*\.([cm]?[jt]s|[jt]sx|vue)$|frontend/|scripts/|tools/oxlint/|baselines/|package\.json|pnpm-|\.oxlintrc|\.prettier' ;;
    # A change outside the module graph can reach any test: configuration, packages, fixtures, files that tests read.
    every_unit) echo "frontend/src/test/|package\.json|pnpm-|[^/]+\.(ts|js|json)$|$pipeline|(frontend|suite)/(?!.*\.(vue|ts|js|mjs|md|py|html)$)(?!.*/(doctype|workspace|report|locale)/)" ;;
    python) echo '.*\.(py|html|css|[cm]?[jt]s|vue)$|pyproject\.toml|\.coveragerc' ;;
    backend) echo 'suite/(?!meet/(sfu-server|recorder-server|types)/)|skills/|pyproject\.toml|\.coveragerc' ;;
    mail) echo 'suite/(mail|calendar|suite_core)/|pyproject\.toml' ;;
    unified) echo "$app_shell|frontend/|suite/(?!meet/(sfu-server|recorder-server|types)/)|e2e/unified-frontend/" ;;
    # Of the unified suite, the specs of Drive's files, which nothing that belongs to calls or mail alone can reach.
    files) echo "$app_shell|frontend/(?!src/apps/(meet|mail|calendar)/|src/shims/|recorder/)|suite/(?!meet/|mail/|calendar/|public/meet/)|e2e/unified-frontend/" ;;
    drive) echo "$app_shell|frontend/(packages|src/apps/(drive|writer|sheets|slides|draw))/|suite/(content|drive|writer|slides|sheets|draw|public/(drive|slides))/|e2e/drive-backed-apps/" ;;
    meet) echo "$app_shell|frontend/src/(apps/(meet|calendar)|shims)/|suite/(meet|calendar|public/meet)/|realtime/|e2e/meet/" ;;
    realtime) echo 'realtime/' ;;
    sfu) echo 'suite/meet/(sfu-server/|types/|recording/contracts/v1\.json$|speech-vocabulary\.json$)' ;;
    recorder) echo 'suite/meet/(recorder-server/|types/|recording/contracts/)|frontend/recorder/|vite\.recorder\.config\.ts$' ;;
    *) echo "Unknown area $1" >&2; exit 2 ;;
  esac
}

if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then
  bash .github/scripts/pr-changed-files.sh "$BASE_SHA" "$GITHUB_SHA" > "$changed"
elif [[ -s .github/exp-changed ]]; then
  cp .github/exp-changed "$changed"
else
  git ls-files > "$changed"
fi

run=0
for area in "$@"; do
  hit=0
  if grep -Pq "^($(pattern "$area")|$pipeline)" "$changed"; then hit=1; run=1; fi
  echo "$area=$hit" | tee -a "$GITHUB_OUTPUT"
done
echo "run=$run" >> "$GITHUB_OUTPUT"
