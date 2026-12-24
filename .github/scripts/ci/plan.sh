#!/usr/bin/env bash
# Choose a change's jobs, each small enough to finish within two minutes.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
flags="$(mktemp)"
GITHUB_OUTPUT="$flags" bash "$here/changed.sh" frontend every_unit backend mail unified drive meet realtime sfu recorder
changed() { grep -qx "$1=1" "$flags"; }
shards() { local i; for ((i = 1; i <= $2; i++)); do echo "${1:+$1 }$i/$2"; done; }
answer() { echo "$1=$(jq -Rsc 'split("\n") | map(select(. != ""))')" | tee -a "$GITHUB_OUTPUT"; }

# The organisation runs some twenty jobs at once, so more shards than these wait for each other.
units=2 backend=3 unified=4 drive=3 meet=8
if changed every_unit; then units=3; fi
# One job of our box has the cores of several of those, which leaves room for another E2E shard.
if [[ -z "${HOSTED:-}" ]]; then units=1 backend=2 unified=5; fi
if changed realtime || changed sfu || changed recorder; then echo servers=1 >> "$GITHUB_OUTPUT"; fi
if changed mail; then echo mail=1 >> "$GITHUB_OUTPUT"; fi
if changed frontend || changed every_unit; then shards "" "$units"; fi | answer unit
if changed backend; then shards "" "$backend"; fi | answer backend
# The nightly run for our box follows one that had these.
[[ "$GITHUB_EVENT_NAME" != schedule || -n "${HOSTED:-}" ]] || { echo 'e2e=[]' >> "$GITHUB_OUTPUT"; exit 0; }
{
  if changed unified; then shards unified "$unified"; fi
  if changed drive; then shards drive "$drive"; fi
  if changed meet; then shards meet "$meet"; fi
} | answer e2e
