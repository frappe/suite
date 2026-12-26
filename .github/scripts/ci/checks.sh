#!/usr/bin/env bash
# Run every static check beside each other.
#   FRONTEND, PYTHON  1 to run that half of the checks
#   BUILD             1 to build the frontend as well, for the run's E2E tests
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"
changed="$RUNNER_TEMP/changed"
tools="$RUNNER_TEMP/python-tools"
rules="$RUNNER_TEMP/semgrep-rules"

# Lines of the change that name a file still there, by extension; whole tree off a pull request.
changed_files() { grep -E "$1" "$changed" | while IFS= read -r file; do if [[ -f "$file" ]]; then echo "$file"; fi; done; }

typecheck() { node scripts/typecheck.mjs; }
typecheck_sheets() { pnpm typecheck:sheets; }
e2e_packages() { cd e2e; yarn install --frozen-lockfile --non-interactive; }
typecheck_e2e() { e2e_packages; yarn typecheck; }
oxlint() { pnpm exec oxlint --threads=4 --quiet .; }
# Without its cache it takes 3 GB, which beside oxlint's 2 GB comes close to what the box gives a runner.
eslint() { settled oxlint; node scripts/lint.mjs; }
untranslated() { pnpm check:untranslated; }
formatting() { pnpm format:check; }
policy() {
  local each running=()
  for each in "pnpm check:meet-types" "node --test suite/meet/type-policy/check.test.mjs .github/scripts/comment-policy.test.mjs .github/scripts/ci/impact/slot.test.mjs" \
    "pnpm test:anti-slop" "pnpm check:contract" "pnpm check:import-boundaries" "pnpm test:coverage-reporting" "pnpm check:comments" \
    "pnpm test:fonts" "pnpm test:build-plugins"; do
    $each & running+=($!)
  done
  for each in "${running[@]}"; do wait "$each"; done
}
realtime_tests() { node --test 'realtime/*.test.js'; }
knip() { local workspace; for workspace in root e2e; do pnpm knip:$workspace || [[ $? == 1 ]]; done; }
# Its findings are for reading, as on develop, and fail nothing, so they go on the run's page: a task's log shows only when it fails.
audit() { { echo '```'; pnpm audit --prod --audit-level high 2>&1 || true; echo '```'; } >> "$GITHUB_STEP_SUMMARY"; }
build() { bash "$here/share-build.sh"; }
# The E2E tests load fewer, larger chunks than production does, so the budget needs a build of its own.
bundle_budget() {
  SUITE_SOURCEMAP=0 SUITE_BUILD_MANIFEST=.vite/bundle-budget-manifest.json pnpm build
  pnpm check:bundle-budget --built
  test -z "$(find suite/public/frontend/assets -name 'Inter*.var*')"
}
ensure_uv() {
  PATH="$HOME/pilot/.ci/bin:$HOME/.local/bin:$PATH"
  command -v uv > /dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh > /dev/null
}
python_tools() {
  ensure_uv
  uv venv --quiet --python 3.14 "$tools"
  uv pip install --quiet --python "$tools/bin/python" pip-audit "ruff==0.12.3" "coverage~=7.14.1"
}
semgrep_tools() {
  ensure_uv
  uv venv --quiet --python 3.14 "$tools-semgrep" & git clone --quiet --depth 1 https://github.com/frappe/semgrep-rules.git "$rules"
  wait
  uv pip install --quiet --python "$tools-semgrep/bin/python" semgrep
}
ruff() { "$tools/bin/ruff" format --check .; "$tools/bin/ruff" check .; }
ci_scripts() { "$tools/bin/python" -m unittest discover .github/scripts -p 'test_*.py'; }
# The audit refuses to cache under a home directory that others can write, as the box's is.
dependencies() {
  chmod go-w "$HOME"
  ensure_uv
  uv pip compile --quiet --python "$tools/bin/python" pyproject.toml --output-file "$RUNNER_TEMP/requirements.txt" > /dev/null
  "$tools/bin/pip-audit" --desc on --ignore-vuln GHSA-rr9w-vmjp-9cg9 --no-deps --disable-pip --requirement "$RUNNER_TEMP/requirements.txt"
}
semgrep() {
  local files
  changed_files '\.(py|html|css|json|ya?ml|[cm]?[jt]sx?|vue)$' > "$RUNNER_TEMP/semgrep-files"
  mapfile -t files < "$RUNNER_TEMP/semgrep-files"
  [[ ${#files[@]} -gt 0 ]] || return 0
  PATH="$tools-semgrep/bin:$PATH" "$tools-semgrep/bin/semgrep" scan --config "$rules/rules" --config r/python.lang.correctness "${files[@]}"
}

# CHECKS names the ones to run, for a run that spreads them over jobs.
if [[ -n "${CHECKS:-}" ]]; then
  for name in $CHECKS; do
    case "$name" in
      ruff | ci_scripts | dependencies) task "$name" python_tools ;;
      semgrep) task "$name" semgrep_tools ;;
      # It reads the types that the E2E suites' configuration names.
      oxlint) task e2e_packages; task oxlint e2e_packages ;;
      *) task "$name" ;;
    esac
  done
  finish
  exit
fi

# The E2E tests wait for the build, and nothing makes the types quicker to check, so the rest gives way to both.
budget_needs=()
if [[ "${BUILD:-}" == 1 ]]; then
  task build
  budget_needs=(build)
fi
[[ "${FRONTEND:-}" != 1 ]] || task typecheck
TASKS_NICE=10
if [[ "${PYTHON:-}" == 1 ]]; then
  task python_tools
  for name in ruff ci_scripts dependencies; do task "$name" python_tools; done
  task semgrep_tools
  task semgrep semgrep_tools
fi
if [[ "${FRONTEND:-}" == 1 ]]; then
  for name in typecheck_sheets typecheck_e2e oxlint eslint untranslated formatting policy; do task "$name"; done
  task bundle_budget "${budget_needs[@]}"
fi
finish
