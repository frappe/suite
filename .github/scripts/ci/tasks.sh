# Run named shell functions in parallel, each after the ones it needs; source this file.
#   task <name> [needed task...]   runs function <name> in the background once its needs are done
#   finish                         waits for all, prints a timeline and any failed task's log
tasks_dir="$(mktemp -d)"
tasks=()
tasks_t0=$EPOCHREALTIME
since() { awk -v a="$tasks_t0" -v b="$EPOCHREALTIME" 'BEGIN{printf "%.1f", b-a}'; }

task() {
  local name=$1; shift
  tasks+=("$name")
  (
    for need in "$@"; do
      until [[ -e "$tasks_dir/$need.done" ]]; do
        [[ -e "$tasks_dir/failed" ]] && exit 0
        sleep 0.1
      done
    done
    local from; from=$(since)
    if (set -euo pipefail; "$name") > "$tasks_dir/$name.log" 2>&1; then
      echo "$from $(since) $name" >> "$tasks_dir/timeline"
      touch "$tasks_dir/$name.done"
    else
      echo "$from $(since) $name FAILED" >> "$tasks_dir/timeline"
      echo "$name" >> "$tasks_dir/failed"
    fi
  ) &
}

finish() {
  local name
  for name in "${tasks[@]}"; do
    until [[ -e "$tasks_dir/$name.done" || -e "$tasks_dir/failed" ]]; do sleep 0.1; done
  done
  sort -n "$tasks_dir/timeline"
  if [[ -e "$tasks_dir/failed" ]]; then
    while read -r name; do echo "::group::$name"; cat "$tasks_dir/$name.log"; echo "::endgroup::"; done < "$tasks_dir/failed"
    return 1
  fi
}
