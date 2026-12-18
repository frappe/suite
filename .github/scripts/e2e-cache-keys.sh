#!/usr/bin/env bash
set -euo pipefail

site="${1:?site name required}"
os="${RUNNER_OS:-Linux}"
arch="${RUNNER_ARCH:-X64}"
bench_dir="$HOME/pilot/benches/frappe-bench"

if [[ -d "$bench_dir/apps/frappe/.git" ]]; then
  frappe_sha="$(git -C "$bench_dir/apps/frappe" rev-parse --short=12 HEAD)"
else
  frappe_sha="$(git ls-remote https://github.com/frappe/frappe.git refs/heads/develop | awk '{print $1}' | cut -c1-12)"
fi

assets_hash="$(git ls-files -s -- \
  frontend \
  frappe-ui \
  tailwind.config.js \
  postcss.config.js \
  'vite*.config.ts' \
  'tsconfig*.json' \
  package.json \
  pnpm-lock.yaml \
  pnpm-workspace.yaml \
  .npmrc \
  .pnpmfile.cjs \
  patches \
  scripts/build-all.mjs \
  scripts/build-content.mjs \
  scripts/copy-noise-suppression-assets.mjs \
  'suite/*/content/converter-version.json' \
  suite/meet/types \
  suite/meet/recording/contracts \
  .github/scripts/e2e-cache-keys.sh \
  | sha256sum | cut -c1-12)"

site_hash="$(git ls-files -s -- \
  'suite/**/doctype/**' \
  'suite/**/workspace/**' \
  'suite/fixtures/**' \
  'suite/patches.txt' \
  'suite/patches/**' \
  'suite/hooks.py' \
  'suite/modules.txt' \
  'suite/composition/lifecycle.py' \
  'suite/**/install.py' \
  'suite/content/**' \
  'suite/writer/content/**' \
  'suite/sheets/content/**' \
  'suite/slides/content/**' \
  'suite/drive/framework/**' \
  'suite/suite_core/file_size.py' \
  'suite/meet/utils.py' \
  'suite/api/account.py' \
  '.github/scripts/e2e-configure-site.sh' \
  '.github/scripts/e2e-cache-keys.sh' \
  | sha256sum | cut -c1-12)"

{
  echo "assets_key=e2e-assets-v1-${os}-${arch}-${assets_hash}"
  echo "site_key=e2e-site-v1-${site}-${os}-${arch}-${frappe_sha}-${site_hash}"
} >> "$GITHUB_OUTPUT"
