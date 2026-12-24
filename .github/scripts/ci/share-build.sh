#!/usr/bin/env bash
# Build the frontend here, unless the cache had it, and leave it for the run's other jobs. Needs its packages installed.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
built="$HOME/.cache/assets"
[[ -f "$built/assets.tar.gz" ]] || SUITE_MERGE_CHUNKS_BELOW_KB=150 bash "$here/build.sh" "$built"
printf '%s\n' assets noise | xargs -P 2 -I '{}' python3 "$here/artifact.py" put '{}' "$built/{}.tar.gz"
