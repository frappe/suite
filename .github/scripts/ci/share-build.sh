#!/usr/bin/env bash
# Build the frontend here and leave it for the run's other jobs. Needs its packages installed.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
built="$HOME/.cache/assets"
SUITE_MERGE_CHUNKS_BELOW_KB=150 bash "$here/build.sh" "$built"
printf '%s\n' assets noise ${BUNDLES_FROM_BUILD:+bundles} | xargs -P 3 -I '{}' python3 "$here/artifact.py" put '{}' "$built/{}.tar.gz"
