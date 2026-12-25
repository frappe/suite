# Run named shell functions in parallel, each after the ones it needs; source this file.
#   task <name> [needed task...]   runs function <name> in the background once its needs are done
#   TASKS_NICE                     how far the tasks after it give way to others, 0 to 19
#   settled <name>                 waits until that task has passed or failed
#   finish                         waits for all, TASKS_SECONDS at most, or 7 minutes, prints a timeline and each failed task's log; what needs a failed task is skipped
tasks_dir="$(mktemp -d)"
tasks=()
tasks_t0=$EPOCHREALTIME
since() { awk -v a="$tasks_t0" -v b="$EPOCHREALTIME" 'BEGIN{printf "%.1f", b-a}'; }

task() {
  local name=$1; shift
  tasks+=("$name")
  (
    [[ -z "${TASKS_NICE:-}" ]] || renice -n "$TASKS_NICE" $BASHPID > /dev/null
    for need in "$@"; do
      until [[ -e "$tasks_dir/$need.done" ]]; do
        if [[ -e "$tasks_dir/$need.failed" ]]; then touch "$tasks_dir/$name.failed"; exit 0; fi
        sleep 0.1
      done
    done
    local from status=0; from=$(since)
    # In the background, because a shell ignores -e in whatever it runs as a condition.
    (set -euo pipefail; "$name") > "$tasks_dir/$name.log" 2>&1 &
    wait $! || status=$?
    if [[ $status -eq 0 ]]; then
      echo "$from $(since) $name" >> "$tasks_dir/timeline"
      touch "$tasks_dir/$name.done"
    else
      echo "$from $(since) $name FAILED" >> "$tasks_dir/timeline"
      echo "$name" >> "$tasks_dir/failures"
      touch "$tasks_dir/$name.failed"
    fi
  ) &
}

# The checkout into the bench, without the frontend's packages, which the workspace may hold and nothing there reads.
copy_suite() {
  mkdir -p "$bench/apps/suite"
  find "$GITHUB_WORKSPACE" -mindepth 1 -maxdepth 1 ! -name node_modules -exec cp -a -t "$bench/apps/suite" {} +
}

settled() { until [[ -e "$tasks_dir/$1.done" || -e "$tasks_dir/$1.failed" ]]; do sleep 0.1; done; }

finish() {
  local name
  for name in "${tasks[@]}"; do
    until [[ -e "$tasks_dir/$name.done" || -e "$tasks_dir/$name.failed" ]]; do
      if (($(since | cut -d. -f1) >= ${TASKS_SECONDS:-420})); then
        echo "$(since) - $name HANGS" >> "$tasks_dir/timeline"
        echo "$name" >> "$tasks_dir/failures"
        break
      fi
      sleep 0.1
    done
  done
  touch "$tasks_dir/timeline"
  sort -n "$tasks_dir/timeline"
  if [[ -e "$tasks_dir/failures" ]]; then
    while read -r name; do echo "::group::$name"; cat "$tasks_dir/$name.log" || true; echo "::endgroup::"; done < "$tasks_dir/failures"
    echo "::error::Failed: $(paste -sd' ' "$tasks_dir/failures")"
    return 1
  fi
}
