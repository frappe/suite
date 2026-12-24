#!/usr/bin/env bash
# Run the tests of the Node servers a change touches: servers.sh, after changed.sh. REALTIME, SFU, RECORDER=1 for each.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
source "$here/tasks.sh"

install_server() { yarn --cwd "suite/meet/$1" install --frozen-lockfile --non-interactive --cache-folder "$RUNNER_TEMP/yarn-$1"; }

realtime() { node --test 'realtime/*.test.js'; }

ffmpeg_tool() { command -v ffmpeg > /dev/null || { sudo apt-get update -qq; sudo apt-get install -y -qq --no-install-recommends ffmpeg; }; }
sfu_packages() { install_server sfu-server; }
sfu() {
  cd suite/meet/sfu-server
  mkdir -p test-results
  node -e 'require("mediasoup").createWorker().then(worker => worker.close())'
  yarn test:ci
}

recorder_packages() { install_server recorder-server; }
recorder_page() { bash "$here/install-node-modules.sh"; pnpm build:recorder; }
recorder() {
  cd suite/meet/recorder-server
  mkdir -p test-results
  RECORDER_CHROMIUM_NO_SANDBOX=1 xvfb-run --auto-servernum yarn test:ci
}

[[ "${REALTIME:-}" != 1 ]] || task realtime
if [[ "${SFU:-}" == 1 ]]; then
  task ffmpeg_tool
  task sfu_packages
  task sfu ffmpeg_tool sfu_packages
fi
if [[ "${RECORDER:-}" == 1 ]]; then
  task recorder_packages
  task recorder_page
  task recorder recorder_packages recorder_page
fi
finish
