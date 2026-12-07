#!/usr/bin/env bash
# Run Suite's backend tests in concurrent workers on one runner.
#
# A SQLite site is a directory, so each shard gets its own copy of the
# template site with its database directory placed in /dev/shm (tmpfs) when
# available to avoid disk fsync overhead. Each copy gets its own db_name
# because Frappe prefixes Redis keys with it.
#
# Usage (from the bench directory): run-sqlite-backend-shards.sh <site> <workers> <log-dir>
set -uo pipefail

site=$1
shards=$2
log_dir=$3
mkdir -p "$log_dir"

files_json=$(realpath -m "$log_dir/test-files.json")
counter=$(realpath -m "$log_dir/next-index")
shm_root="/dev/shm/suite-sqlite-shards"

./env/bin/python - "$site" "$shards" "$files_json" "$shm_root" <<'PY'
import json, os, shutil, sqlite3, sys
from pathlib import Path

site, shards, files_json, shm_root = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
template = Path("sites") / site
config = json.loads((template / "site_config.json").read_text())
db_name = config["db_name"]

# Fold the WAL into the main file so a plain copy is complete.
with sqlite3.connect(template / "db" / f"{db_name}.db") as conn:
	conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")

sites_on_tmpfs = os.stat("sites").st_dev == os.stat("/dev/shm").st_dev if os.path.isdir("/dev/shm") else False
shm_free = shutil.disk_usage("/dev/shm").free if os.path.isdir("/dev/shm") else 0
use_shm = (
	(not sites_on_tmpfs)
	and os.path.isdir("/dev/shm")
	and os.access("/dev/shm", os.W_OK)
	and shm_free >= 512 * 1024 * 1024
)
if use_shm:
	shutil.rmtree(shm_root, ignore_errors=True)
	shm_root.mkdir(parents=True, exist_ok=True)

template_db_src = template / "db"
if use_shm:
	shm_first_db = shm_root / site / "db"
	shutil.copytree(template_db_src, shm_first_db)
	shutil.rmtree(template_db_src)
	template_db_src.symlink_to(shm_first_db)

for shard in range(2, shards + 1):
	shard_site = f"{site}_{shard}"
	clone = Path("sites") / shard_site
	shutil.rmtree(clone, ignore_errors=True)
	shutil.copytree(template, clone, symlinks=True, ignore=shutil.ignore_patterns("db"))
	if use_shm:
		shard_db = shm_root / shard_site / "db"
		shutil.copytree(shm_first_db, shard_db)
		(clone / "db").symlink_to(shard_db)
	else:
		shard_db = clone / "db"
		shutil.copytree(template_db_src, shard_db)
	for path in shard_db.glob(f"{db_name}.db*"):
		path.rename(path.with_name(path.name.replace(db_name, f"{db_name}_{shard}", 1)))
	shard_config = dict(config)
	shard_config["db_name"] = f"{db_name}_{shard}"
	(clone / "site_config.json").write_text(json.dumps(shard_config, indent=1))

# Discover all test files once and sort longest-processing-time first so slow
# files start immediately and never stall the tail.
os.chdir("sites")
import frappe
from frappe.parallel_test_runner import get_all_tests

frappe.init(site=site)
test_files = get_all_tests("suite")

HEAVY_FIRST = (
	"test_conversion.py",
	"test_compaction_failures.py",
	"test_presentation_writes.py",
	"test_document_writes.py",
	"test_build_content.py",
	"test_dispatch.py",
	"test_build_tree.py",
	"test_admin_lifecycle.py",
	"test_compaction_triggers.py",
	"test_spreadsheet_writes.py",
	"test_opening.py",
	"test_demo_seed.py",
	"test_synced_writes.py",
	"test_grants.py",
	"test_composite_groups.py",
	"test_drive_adoption.py",
	"test_sync_routes.py",
	"test_skips.py",
	"test_collab.py",
	"test_checker.py",
	"test_architecture.py",
	"test_build.py",
	"test_recorded_runs_0.py",
	"test_recorded_runs_1.py",
	"test_recorded_runs_2.py",
	"test_recorded_runs_3.py",
	"test_recorded_runs_4.py",
	"test_recorded_runs_5.py",
)
priority = {name: i for i, name in enumerate(HEAVY_FIRST)}

def sort_key(entry):
	path, filename = entry
	size = os.path.getsize(os.path.join(path, filename))
	return (priority.get(filename, len(HEAVY_FIRST)), -size, path, filename)

test_files.sort(key=sort_key)
files_json.write_text(json.dumps(test_files))
print(f"Prepared {shards} SQLite shards (sites_tmpfs={sites_on_tmpfs}, db_shm={use_shm}) for {len(test_files)} test files", flush=True)
PY

echo "0" > "$counter"

worker=$(realpath "$(dirname "$0")/sqlite_test_worker.py")

# One long-lived process per site steals test files from the shared queue, so Frappe starts once per worker.
pids=()
for shard in $(seq 1 "$shards"); do
	shard_site=$site
	[ "$shard" -gt 1 ] && shard_site="${site}_${shard}"
	(cd sites && ../env/bin/python "$worker" --app suite --site "$shard_site" \
		--files "$files_json" --queue "$counter" --coverage) > "$log_dir/worker-$shard.log" 2>&1 &
	pids+=("$!")
done

status=0
for pid in "${pids[@]}"; do
	wait "$pid" || status=1
done
cat "$log_dir"/worker-*.log
grep '^\[worker-summary\]' "$log_dir"/worker-*.log || true

# Each process saved its own .coverage.* file; merge them into one report.
(
	cd sites
	../env/bin/python -m coverage combine --keep >/dev/null &&
		../env/bin/python -m coverage xml -o coverage.xml >/dev/null
) || echo "::warning::Could not combine shard coverage"

rm -rf "$shm_root"
exit "$status"
