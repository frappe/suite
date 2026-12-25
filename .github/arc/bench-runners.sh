#!/usr/bin/env bash
# bench-runners.sh up <values file>|down: add or remove the temporary runner group for the benchmark image.
# It only touches the release suite-e2e-bench, so the groups that everybody's CI uses stay as they are.
set -euo pipefail
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
helm list --namespace arc-ax102-runners --short | grep -qx suite-e2e-drive || { echo "This is not the server with Suite's runners." >&2; exit 1; }
if [[ "$1" == down ]]; then
  helm uninstall suite-e2e-bench --namespace arc-ax102-runners
  exit
fi
# The image first, so that no job waits for its download.
k3s crictl pull "$(sed -n 's/^ *image: \(ghcr.*benchmark-.*\)/\1/p' "$2" | head -1)"
helm upgrade --install suite-e2e-bench --namespace arc-ax102-runners --version 0.14.2 --values "$2" \
  oci://ghcr.io/actions/actions-runner-controller-charts/gha-runner-scale-set
helm list --namespace arc-ax102-runners
