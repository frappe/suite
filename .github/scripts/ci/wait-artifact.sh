#!/usr/bin/env bash
# Download an artifact another job of this run is still producing: wait-artifact.sh <name> <dir>
set -euo pipefail
name=$1; dir=$2
api="$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
get() { curl --fail --silent --show-error --location --retry 3 --header "Authorization: Bearer $GH_TOKEN" "$@"; }
deadline=$((SECONDS + ${WAIT_SECONDS:-120}))
until url="$(get "$api/artifacts?name=$name" | jq -er '.artifacts[0].archive_download_url')"; do
  if ((SECONDS > deadline)); then echo "No artifact $name after ${WAIT_SECONDS:-120}s" >&2; exit 1; fi
  sleep 1
done
echo "Ready after ${SECONDS}s"
mkdir -p "$dir"
python3 "$(dirname "$(readlink -f "$0")")/fetch.py" "$url" "$dir.zip"
python3 -m zipfile -e "$dir.zip" "$dir"
echo "Downloaded $(du -h "$dir.zip" | cut -f1) after ${SECONDS}s"
rm "$dir.zip"
