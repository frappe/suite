#!/usr/bin/env bash
set -euo pipefail

results="$GITHUB_WORKSPACE/test-results/backend"
mkdir -p "$results"
queue_dir="$RUNNER_TEMP/mariadb-queue"
mkdir -p "$queue_dir"
modules_json="$queue_dir/modules.json"
queue_counter="$queue_dir/queue.txt"

(
  cd sites
  ../env/bin/python - "$modules_json" <<'PY'
import json
import sys
from pathlib import Path

import frappe

HEAVY_FIRST = (
    "suite.writer.content.tests.test_conversion",
    "suite.writer.http.tests.test_document_writes",
    "suite.drive.tests.test_build_content",
    "suite.writer.content.tests.test_opening",
    "suite.slides.http.tests.test_presentation_writes",
    "suite.drive.http.tests.test_dispatch",
    "suite.sheets.sync.tests.test_recorded_runs_0",
    "suite.sheets.sync.tests.test_recorded_runs_1",
    "suite.sheets.sync.tests.test_recorded_runs_2",
    "suite.sheets.sync.tests.test_recorded_runs_3",
    "suite.sheets.sync.tests.test_recorded_runs_4",
    "suite.sheets.sync.tests.test_recorded_runs_5",
    "suite.slides.tests.test_composite_groups",
    "suite.writer.tests.test_drive_adoption",
    "suite.drive.tests.test_build_tree",
    "suite.drive.tests.test_comments",
    "suite.composition.tests.test_demo_seed",
    "suite.drive.tests.test_content",
    "suite.drive.tests.test_nodes",
    "suite.meet.api.test.test_recording",
    "suite.sheets.http.tests.test_spreadsheet_writes",
    "suite.slides.content.tests.test_conversion",
    "suite.sheets.content.tests.test_conversion",
)
heavy_rank = {m: i for i, m in enumerate(HEAVY_FIRST)}

root = Path(frappe.get_app_path("suite"))
entries = []
for path, dirs, files in root.walk():
    dirs[:] = [
        d
        for d in dirs
        if not d.startswith(".") and d not in {"locals", "node_modules", "public", "__pycache__"}
    ]
    for name in files:
        if name.startswith("test_") and name.endswith(".py") and name != "test_runner.py":
            file_path = path / name
            module = ".".join(file_path.relative_to(root.parent).with_suffix("").parts)
            entries.append((module, file_path.stat().st_size))

entries.sort(key=lambda item: (heavy_rank.get(item[0], len(HEAVY_FIRST)), -item[1], item[0]))
Path(sys.argv[1]).write_text(json.dumps([m for m, _ in entries]))
print(f"Discovered {len(entries)} test modules for MariaDB dynamic queue", flush=True)
PY
)
printf '0\n' > "$queue_counter"

run_shard() {
  local shard=$1 site=$2
  cd sites
  ../env/bin/python "$GITHUB_WORKSPACE/.github/scripts/mariadb_test_shard.py" \
    "$shard" "$site" "$results" \
    --modules "$modules_json" \
    --queue "$queue_counter"
}

sites=(test_site test_site_{1..5})
pids=()
for index in "${!sites[@]}"; do
  (set -e; run_shard "$index" "${sites[index]}") > "$RUNNER_TEMP/backend-$index.log" 2>&1 &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do
  wait "$pid" || status=1
done
cat "$RUNNER_TEMP"/backend-*.log
exit "$status"
