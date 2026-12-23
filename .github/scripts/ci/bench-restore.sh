#!/usr/bin/env bash
# Turn a restored seed into this commit's bench.
set -euo pipefail
source "$(dirname "$0")/bench-lib.sh"
printf '%s\n' "$HOME/pilot/bin" "$HOME/.local/bin" >> "$GITHUB_PATH"
sudo tar -C / --zstd -xf "$HOME/pilot/.ci/system.tar.zst" --keep-directory-symlink
sudo ldconfig 2>/dev/null
cd "$bench"
git -C apps/suite fetch --quiet --no-tags --depth 1 "$GITHUB_WORKSPACE" HEAD
git -C apps/suite checkout --quiet -f FETCH_HEAD
git -C apps/suite clean -fdxq
