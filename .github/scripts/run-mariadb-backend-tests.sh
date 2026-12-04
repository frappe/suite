#!/usr/bin/env bash
set -euo pipefail
results="$GITHUB_WORKSPACE/test-results/backend"
mkdir -p "$results"
case $1 in
  0) shards=(0 1 5) ;;
  1) shards=(2 3 4) ;;
  *) exit 2 ;;
esac

run_shard() {
  local shard=$1 site=$2
  pilot frappe --site "$site" set-config allow_tests true
  pilot frappe --site "$site" set-config throttle_user_limit 1000 --parse
  cd sites
  ../env/bin/python "$GITHUB_WORKSPACE/.github/scripts/mariadb_test_shard.py" "$shard" "$site" "$results"
}

sites=(test_site test_site_peer test_site_third)
pids=()
for index in "${!shards[@]}"; do
  (set -e; run_shard "${shards[index]}" "${sites[index]}") > "$RUNNER_TEMP/backend-${shards[index]}.log" 2>&1 &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do
  wait "$pid" || status=1
done
cat "$RUNNER_TEMP"/backend-*.log
exit "$status"
