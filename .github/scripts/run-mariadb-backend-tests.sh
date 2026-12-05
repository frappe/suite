#!/usr/bin/env bash
set -euo pipefail
results="$GITHUB_WORKSPACE/test-results/backend"
mkdir -p "$results"
run_shard() {
  local shard=$1 site=$2
  # Pilot grants the original site user access from its TCP host; cloned users accept local connections.
  if [[ $site == test_site ]]; then unset FRAPPE_DB_SOCKET; fi
  cd sites
  ../env/bin/python "$GITHUB_WORKSPACE/.github/scripts/mariadb_test_shard.py" "$shard" "$site" "$results"
}

sites=(test_site test_site_{1..5})
pids=()
for index in "${!sites[@]}"; do
  (set -e; run_shard "$index" "${sites[index]}") > "$RUNNER_TEMP/backend-$index.log" 2>&1 &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do
  wait "$pid" || status=1
done
cat "$RUNNER_TEMP"/backend-*.log
exit "$status"
