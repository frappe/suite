#!/usr/bin/env bash
# Runs in each runner before and after its job: seats.sh start|end. A job sits down only where the server has room for it.
#
# Each job has a size in CPUs, from the file `sizes`. The oldest pull request's jobs start at once; those of the others
# start in order of age, while the sizes of all that run stay within `budget`. CI of a merge keeps to `merge_budget`,
# so that it never fills the server before a pull request comes.
#
# A ticket is a file that a process of the job holds locked. The lock goes with the runner, so nothing is left to clean up.
# Whatever goes wrong here, the job runs: this only decides when.
set -uo pipefail
seats=/seats
here="$(dirname "$(readlink -f "$0")")"
now() { date +%s; }
size_of() { awk -v job="$1" '$1==job{print $2; found=1} END{if(!found) print 6}' "$here/sizes"; }
setting() { awk -v name="$1" '$1==name{print $2}' "$here/sizes"; }
job="${GITHUB_WORKFLOW// /-}/${GITHUB_JOB:-}"
used_cpu() { awk '/usage_usec/{print $2; exit}' /sys/fs/cgroup/cpu.stat; }

if [[ "$1" == end ]]; then
  read -r began waited cpu < "$HOME/.seat"
  ran=$(($(now) - began))
  echo "$(now) $GITHUB_RUN_ID $GITHUB_REF_NAME $job waited $waited ran $ran cpus $(((($(used_cpu) - cpu) / 100000) / (ran > 0 ? ran : 1)))e-1" >> "$seats/log"
  # The lock would go only with the runner, some seconds later.
  pkill -f "seat-holder" || true
  exit 0
fi

case "$GITHUB_REF_NAME" in develop | main | exp/merge-load) kind=merge ;; *) kind=pull ;; esac
# The build goes first, because the browser tests of its run wait for it.
[[ "$GITHUB_JOB" == units ]] && rank=0 || rank=1
arrived=$(now)
ticket="$seats/$(printf '%015d' "$GITHUB_RUN_ID")-$rank-$(date +%s%N)-$RUNNER_NAME.ticket"
size=$(size_of "$job") budget=$(setting budget) merge_budget=$(setting merge_budget) patience=$(setting merge_patience)

exec 8> "$seats/lock" || exit 0
flock -w 20 8 || exit 0
echo "$kind $size waiting $arrived" > "$ticket" || exit 0
# Not a child that the runner ends with the hook, and by the name above to be found again.
env -u RUNNER_TRACKING_ID setsid bash -c 'exec 9< "$1"; flock 9; touch "$1.held"; exec 8>&-; exec -a seat-holder sleep infinity' _ "$ticket" 8>&- < /dev/null > /dev/null 2>&1 &
until [[ -e "$ticket.held" ]]; do sleep 0.02; done
rm -f "$ticket.held"
flock -u 8

# Says whether this job may start, by going through the jobs as if each took its turn now.
may_start() {
  local file run kind size state since used=0 merges=0 oldest='' blocked=0 merge_blocked=0
  local -a live=()
  for file in "$seats"/*.ticket; do
    if flock -n "$file" true; then rm -f "$file"; continue; fi
    read -r kind size state since < "$file"
    run="$(basename "$file")"; run="${run%%-*}"
    live+=("$file $run $kind $size $state $since")
    if [[ $state == running ]]; then used=$((used + size)); [[ $kind == merge ]] && merges=$((merges + size)); fi
    [[ -z "$oldest" && $kind == pull ]] && oldest=$run
  done
  # Pull requests by age, then merges by age.
  for wanted in pull merge; do
    for entry in ${live[@]+"${live[@]}"}; do
      read -r file run kind size state since <<< "$entry"
      [[ $kind == "$wanted" && $state == waiting ]] || continue
      if [[ $kind == pull ]]; then
        if [[ $run == "$oldest" ]] || ((!blocked && used + size <= budget)); then used=$((used + size)); else blocked=1; [[ $file == "$ticket" ]] && return 1; continue; fi
      else
        # A merge waits for the pull requests' leftovers, but not for ever. One job of it may always run alone.
        if ((!merge_blocked && (merges == 0 || merges + size <= merge_budget) && (used + size <= budget || $(now) - since > patience))); then
          used=$((used + size)) merges=$((merges + size))
        else merge_blocked=1; [[ $file == "$ticket" ]] && return 1; continue; fi
      fi
      [[ $file == "$ticket" ]] && return 0
    done
  done
  return 0
}

while (($(now) - arrived < 1200)); do
  flock -w 20 8 || break
  if may_start; then break; fi
  flock -u 8
  sleep 0.5
done
echo "$kind $size running $arrived" > "$ticket"
flock -u 8
waited=$(($(now) - arrived))
echo "$(now) $waited $(used_cpu)" > "$HOME/.seat"
echo "Started after waiting ${waited}s for room; $job takes $size of $budget CPUs."
exit 0
