#!/usr/bin/env bash
set -euo pipefail

db_engine="${1:?db_engine required}"
os="${RUNNER_OS:-Linux}"
arch="${RUNNER_ARCH:-X64}"

frappe_sha=""
for _ in 1 2 3; do
  if ref="$(git ls-remote https://github.com/frappe/frappe.git refs/heads/develop 2>/dev/null)" && [[ -n "$ref" ]]; then
    frappe_sha="$(awk '{print $1}' <<< "$ref" | cut -c1-12)"
    break
  fi
  sleep 2
done
if [[ -z "$frappe_sha" ]]; then
  frappe_sha="fallback-$(date -u +%Y%m%d)"
fi

py_ver="$(python3 -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
bench_hash="$(sha256sum pyproject.toml .github/scripts/be-prepare-bench.sh | sha256sum | cut -c1-12)"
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
  '.github/scripts/clone-mariadb-test-site.sh' \
  '.github/scripts/be-cache-keys.sh' \
  | sha256sum | cut -c1-12)"
yjs_ver="$(jq -r '.dependencies.yjs' package.json | tr -cd 'A-Za-z0-9._-')"
head_short="$(git rev-parse --short HEAD)"

{
  echo "bench_key=be-bench-v1-${db_engine}-${os}-${arch}-py${py_ver}-${frappe_sha}-${bench_hash}"
  echo "site_key=be-site-v1-${db_engine}-${os}-${arch}-py${py_ver}-${frappe_sha}-${site_hash}"
  echo "mypy_key=be-mypy-v1-${os}-${arch}-py${py_ver}-${frappe_sha}-${head_short}"
  echo "mypy_restore=be-mypy-v1-${os}-${arch}-py${py_ver}-${frappe_sha}-"
  echo "yjs_key=be-yjs-v1-${os}-${arch}-$(node --version)-${yjs_ver}"
} >> "$GITHUB_OUTPUT"
