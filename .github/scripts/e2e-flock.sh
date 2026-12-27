#!/usr/bin/env bash
# Flock for Meet's E2E tests, from its checkout: e2e-flock.sh prepare|start
#   prepare  build it and create its site, then stop it, so that its files can be cached
#   start    run what prepare or the cache left
set -euo pipefail
export ONNXRUNTIME_NODE_INSTALL=skip

# Every run downloads these files, and the calls use none of what this removes.
trim() {
  rm -rf .dev/mediasoup-release .dev/control-bench/apps/frappe/.git node_modules/typescript
  rm -rf node_modules/onnxruntime-node/bin/*/{darwin,win32} node_modules/onnxruntime-node/bin/*/linux/arm64
  cd .dev/control-bench/env/lib/python*/site-packages
  rm -rf lancedb pyarrow litellm googleapiclient typst cv2 opencv_python_headless.libs onnxruntime _duckdb.* \
    plutoprint.libs jedi rapidocr botocore numpy numpy.libs faker openai pillow.libs
}

case "$1" in
  prepare)
    CI_CONTROL_STOP_AFTER_INIT=1 GITHUB_ENV='' GITHUB_PATH='' bash scripts/ci-control-setup.sh & control=$!
    yarn install --frozen-lockfile --non-interactive --check-files --ignore-engines
    ./scripts/fetch-mediasoup.sh
    yarn --ignore-engines build
    yarn install --production --frozen-lockfile --non-interactive --ignore-engines --ignore-scripts
    ./scripts/fetch-mediasoup.sh
    wait "$control"
    trim
    ;;
  start)
    CONTROL_SKIP_MIGRATE=1 bash scripts/ci-control-setup.sh
    ;;
esac
