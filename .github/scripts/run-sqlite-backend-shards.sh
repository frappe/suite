#!/usr/bin/env bash
# Run Suite's backend tests in concurrent workers on one runner.
#
# A SQLite site is a directory, so each extra shard gets a copy of the
# template site. Each copy gets its own db_name because Frappe prefixes
# Redis keys with it.
#
# Usage (from the bench directory): run-sqlite-backend-shards.sh <site> <workers> <log-dir>
set -uo pipefail

site=$1
shards=$2
log_dir=$3
mkdir -p "$log_dir"

./env/bin/python - "$site" "$shards" <<'PY'
import json, shutil, sqlite3, sys
from pathlib import Path

site, shards = sys.argv[1], int(sys.argv[2])
template = Path("sites") / site
config = json.loads((template / "site_config.json").read_text())
db_name = config["db_name"]

# Fold the WAL into the main file so a plain copy is complete.
with sqlite3.connect(template / "db" / f"{db_name}.db") as conn:
	conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")

for shard in range(2, shards + 1):
	clone = Path("sites") / f"{site}_{shard}"
	shutil.rmtree(clone, ignore_errors=True)
	shutil.copytree(template, clone, symlinks=True)
	for path in (clone / "db").glob(f"{db_name}.db*"):
		path.rename(path.with_name(path.name.replace(db_name, f"{db_name}_{shard}", 1)))
	config["db_name"] = f"{db_name}_{shard}"
	(clone / "site_config.json").write_text(json.dumps(config, indent=1))
PY

# Workers pull small chunks from a shared counter, so one slow chunk does not hold
# up a fixed quarter of the suite. Chunks follow module order, and the slowest
# modules (Writer, Slides) sort last, so hand chunks out last first.
chunks=$((shards * 8))
counter="$log_dir/next-chunk"
echo "$chunks" > "$counter"

worker=$(realpath "$(dirname "$0")/sqlite_test_worker.py")
counter=$(realpath "$counter")

# One long-lived process per site runs chunk after chunk, so Frappe starts once per worker.
pids=()
for shard in $(seq 1 "$shards"); do
	shard_site=$site
	[ "$shard" -gt 1 ] && shard_site="${site}_${shard}"
	(cd sites && ../env/bin/python "$worker" --app suite --site "$shard_site" \
		--queue "$counter" --chunks "$chunks" --coverage) > "$log_dir/worker-$shard.log" 2>&1 &
	pids+=("$!")
done

status=0
for pid in "${pids[@]}"; do
	wait "$pid" || status=1
done
cat "$log_dir"/worker-*.log

# Each process saved its own .coverage.* file; merge them into one report.
(
	cd sites
	../env/bin/python -m coverage combine --keep >/dev/null &&
		../env/bin/python -m coverage xml -o coverage.xml >/dev/null
) || echo "::warning::Could not combine shard coverage"

exit "$status"
