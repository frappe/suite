#!/usr/bin/env bash
# Choose a change's jobs, so that a job it does not need takes no runner. HOSTED=1 for GitHub's runners.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
flags="$(mktemp)"
GITHUB_OUTPUT="$flags" bash "$here/changed.sh" frontend every_unit backend mail unified drive meet
changed() { grep -qx "$1=1" "$flags"; }
shards() { local i; for ((i = 1; i <= $2; i++)); do echo "${1:+$1 }$i/$2"; done; }
answer() { echo "$1=$(jq -Rsc 'split("\n") | map(select(. != ""))')" | tee -a "$GITHUB_OUTPUT"; }

if [[ "${HOSTED:-}" == 1 ]]; then
  runner=ubuntu-26.04-arm meet_runner=ubuntu-26.04
  units=2 every_unit=5 backend=4 unified=4 drive=4 meet=7
else
  runner=suite-e2e-drive meet_runner=suite-e2e-meet
  units=1 every_unit=2 backend=2 unified=2 drive=2 meet=2
fi
if changed every_unit; then units=$every_unit; fi
{
  echo "runner=$runner"
  echo "meet_runner=$meet_runner"
  echo "every_unit=$(changed every_unit && echo 1 || true)"
  if changed mail; then echo mail=1; fi
  echo "changed<<END"; cat "$RUNNER_TEMP/changed"; echo END
} >> "$GITHUB_OUTPUT"
if changed frontend; then shards "" "$units"; fi | answer unit
if changed backend; then shards "" "$backend"; fi | answer backend
{
  if changed unified; then shards unified "$unified"; fi
  if changed drive; then shards drive "$drive"; fi
  if changed meet; then shards meet "$meet"; fi
} | answer e2e
