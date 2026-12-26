#!/usr/bin/env bash
# together.sh <name> [merge] <pull request, or commit to push as it is>...: replay merged pull requests at once on the benchmark runners, with "merge"
# beside a copy of develop's CI for a merge. Stops them all as soon as anybody else's CI starts. Needs ssh to the server.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
server=root@65.108.73.149 R=repos/frappe/suite/actions
out="${OUT:-/tmp/ci-load}/$1"; mkdir -p "$out"; shift
since() { date -u -d "$1" +%FT%TZ; }
others() {
  gh api "$R/runs?per_page=60&created=>$(since '3 hours ago')" --jq '[.workflow_runs[]|select(.status!="completed" and (.head_branch|startswith("exp/")|not) and (.name|test("E2E|Suite CI")))]|length'
}
until [[ "$(others)" == 0 ]]; do sleep 12; done
tip=$(git rev-parse HEAD) runs=() names=()
push_replay() { # <pull request> <branch>
  local sha index before after
  if [[ $1 =~ ^[0-9a-f]{40}$ ]]; then git push -q --force origin "$1:refs/heads/$2" 2> /dev/null; echo "$1"; return; fi
  sha=$(git log origin/develop --merges --format='%H %s' | awk -v p="#$1" '$5==p{print $1; exit}')
  [[ -n "$sha" ]] || sha=$(git log origin/develop --format='%H %s' | grep -m1 "(#$1)" | cut -d' ' -f1)
  index=$(mktemp -u); export GIT_INDEX_FILE=$index
  git read-tree "$tip"; git diff --binary "$sha^1" "$sha" | git apply -R --cached || return 1
  before=$(git commit-tree "$(git write-tree)" -p "$tip" -m "exp: the code before #$1")
  after=$(git commit-tree "$tip^{tree}" -p "$before" -m "exp: replay #$1")
  unset GIT_INDEX_FILE; rm -f "$index"
  git push -q --force origin "$after:refs/heads/$2" 2> /dev/null; echo "$after"
}
push_merge() {
  local index tree file after
  index=$(mktemp -u); export GIT_INDEX_FILE=$index; git read-tree origin/develop
  for file in suite-ci drive-backed-apps-e2e meet-e2e; do
    # Without the filters on paths and with these runners, as a push.
    blob=$(git show "origin/develop:.github/workflows/$file.yml" | python3 -I -c '
import re, sys
text = sys.stdin.read()
text = re.sub(r"\non:\n.*?\n(?=concurrency:|permissions:|env:|jobs:)", "\non:\n  push:\n    branches: [exp/merge-load]\n\n", text, count=1, flags=re.S)
sys.stdout.write(re.sub(r"suite-e2e-(drive|meet)", "suite-e2e-bench", text))' | git hash-object -w --stdin)
    git update-index --cacheinfo "100644,$blob,.github/workflows/$file.yml"
  done
  tree=$(git write-tree); unset GIT_INDEX_FILE; rm -f "$index"
  after=$(git commit-tree "$tree" -p origin/develop -m "exp: a merge $(date +%s)")
  git push -q --force origin "$after:refs/heads/exp/merge-load" 2> /dev/null; echo "$after"
}
ssh $server 'timeout 1500 vmstat -t 2' > "$out/cpu" & watch=$!
n=0; total=0
for pr in "$@"; do
  if [[ $pr == merge ]]; then sha=$(push_merge); total=$((total + 3)); sleep "${HEAD_START:-20}"
  else n=$((n + 1)); sha=$(push_replay "$pr" "exp/fast-$n") || exit 1; total=$((total + 1)); fi
  names+=("$pr:$sha")
done
ids() { for each in "${names[@]}"; do gh api "$R/runs?head_sha=${each#*:}" --jq '.workflow_runs[].id'; done; }
until [[ $(ids | wc -l) -ge $total ]]; do sleep 3; done
mapfile -t runs < <(ids)
while :; do
  open=0; for id in "${runs[@]}"; do [[ $(gh api "$R/runs/$id" --jq .status) == completed ]] || open=1; done
  ((open)) || break
  if [[ "$(others)" != 0 ]]; then
    for id in "${runs[@]}"; do gh run cancel "$id" > /dev/null 2>&1; done
    echo "STOPPED: somebody else's CI began"; kill $watch; exit 3
  fi
  sleep 6
done
kill $watch
for id in "${runs[@]}"; do gh api "$R/runs/$id" --jq '"\(.name) \(.head_branch) \(.conclusion) https://github.com/frappe/suite/actions/runs/\(.id)"'
  gh api "$R/runs/$id/jobs" --jq '([.jobs[].created_at|fromdate]|min) as $t|"  whole run \(([.jobs[].completed_at|fromdate]|max)-$t)s",(.jobs[]|select(.conclusion!="skipped")|. as $j|([.steps[]|select(.name=="Set up runner")|((.completed_at|fromdate)-(.started_at|fromdate))]|add // 0) as $w|"  \(.name): \((.started_at|fromdate)-$t)-\((.completed_at|fromdate)-$t), of it waited for room \($w) \(.conclusion)")'
done | tee "$out/jobs"
awk '$1 ~ /^[0-9]+$/ {b=100-$15; s+=b; n++; if(b>95)f++; if($1>m)m=$1} END{printf "server: CPU mean %.0f%%, full %d of %d samples, most waiting to run %d\n",s/n,f,n,m}' "$out/cpu" | tee -a "$out/jobs"
