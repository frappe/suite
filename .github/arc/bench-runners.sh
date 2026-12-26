#!/usr/bin/env bash
# bench-runners.sh up <values file> <seats folder>|sizes <seats folder>|down: add or remove the temporary runner group for the benchmark image.
# It only touches the release suite-e2e-bench, so the groups that everybody's CI uses stay as they are.
set -euo pipefail
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
helm list --namespace arc-ax102-runners --short | grep -qx suite-e2e-drive || { echo "This is not the server with Suite's runners." >&2; exit 1; }
# What each job asks before it starts. A runner reads it as it was when the runner began.
rules() {
  kubectl create configmap ci-seats --namespace arc-ax102-runners --from-file="$1" --dry-run=client -o yaml | kubectl apply -f -
}
if [[ "$1" == down ]]; then
  helm uninstall suite-e2e-bench --namespace arc-ax102-runners
  kubectl delete configmap ci-seats --namespace arc-ax102-runners --ignore-not-found
  rm -rf /var/lib/ci-seats
  exit
fi
if [[ "$1" == sizes ]]; then rules "$2"; exit; fi
mkdir -p /var/lib/ci-seats
chmod 1777 /var/lib/ci-seats
rules "$3"
# The image first, so that no job waits for its download.
k3s crictl pull "$(sed -n 's/^ *image: \(ghcr.*benchmark-.*\)/\1/p' "$2" | head -1)"
helm upgrade --install suite-e2e-bench --namespace arc-ax102-runners --version 0.14.2 --values "$2" \
  oci://ghcr.io/actions/actions-runner-controller-charts/gha-runner-scale-set
# The controller sometimes makes two runner sets, deletes one and leaves the listener with that one. The listener then
# only crashes, so have it made again, and take the group away if that does not help.
healthy() {
  local set
  set=$(kubectl get autoscalinglisteners -n arc-ax102-system -o jsonpath='{range .items[?(@.spec.autoscalingRunnerSetName=="suite-e2e-bench")]}{.spec.ephemeralRunnerSetName}{end}')
  [[ -n "$set" ]] && kubectl get ephemeralrunnerset "$set" -n arc-ax102-runners >/dev/null 2>&1 &&
    kubectl get pods -n arc-ax102-system | grep -q '^suite-e2e-bench-.*-listener *1/1 *Running *0 '
}
for attempt in 1 2 3; do
  for _ in {1..5}; do sleep 2; done
  if healthy; then helm list --namespace arc-ax102-runners; exit; fi
  echo "The listener is not healthy (check $attempt); making it again." >&2
  kubectl get autoscalinglisteners -n arc-ax102-system -o name | grep suite-e2e-bench | xargs -r kubectl delete -n arc-ax102-system --timeout=30s
done
helm uninstall suite-e2e-bench --namespace arc-ax102-runners
exit 1
