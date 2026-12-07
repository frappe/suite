"""Compact every history in the differential sets with the server's compaction, for `judge.cjs` to check against Yjs.

Usage: python compact.py <out.json>. A history whose compaction is refused keeps its
rows and is compacted again once more rows arrive (`heal`), as the job would be.
"""

import base64
import concurrent.futures
import gzip
import json
import os
import pathlib
import sys

import pycrdt

from suite.content.compaction import CompactionFailed, compact, load_doc

DIFFERENTIAL_DIR = pathlib.Path(__file__).parent
WRITER_ROOTS = {"default": pycrdt.XmlFragment, "meta": pycrdt.Map}
SLIDES_ROOTS = {"meta": pycrdt.Map, "slides": pycrdt.Map, "provenance": pycrdt.Map}


def roots_of(parts: list[bytes]) -> dict:
    try:
        return SLIDES_ROOTS if "slides" in load_doc(parts).keys() else WRITER_ROOTS
    except Exception:
        return WRITER_ROOTS


def decoded_checkpoint(job: dict) -> bytes | None:
    if job.get("cp"):
        return base64.b64decode(job["cp"])

    return None


def compact_job(job: dict) -> dict:
    checkpoint = decoded_checkpoint(job)
    rows = [base64.b64decode(row) for row in job["rows"]]
    arrivals: list[list[bytes]] = [[]]
    if job.get("heal"):
        arrivals.append([base64.b64decode(job["heal"])])

    parts = list(rows)
    if checkpoint:
        parts.insert(0, checkpoint)

    roots = roots_of(parts)
    outcomes: list[str] = []
    for arriving in arrivals:
        rows += arriving
        try:
            compacted = compact(checkpoint, rows, roots)
            checkpoint = compacted.state
            rows = []
            outcomes.append("compacted")
        except CompactionFailed as error:
            outcomes.append(error.reason)

    fully_compacted = checkpoint and not rows
    encoded_checkpoint = None
    if fully_compacted:
        encoded_checkpoint = base64.b64encode(checkpoint).decode()

    return {"id": job["id"], "outcomes": outcomes, "cp": encoded_checkpoint}


if __name__ == "__main__":
    jobs = []
    for name in ("robust", "emoji"):
        compressed = (DIFFERENTIAL_DIR / f"{name}.json.gz").read_bytes()
        jobs += json.loads(gzip.decompress(compressed))

    workers = max(1, (os.cpu_count() or 2) - 1)
    if workers > 1 and len(jobs) > 1:
        chunksize = max(1, len(jobs) // (workers * 4))
        with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as pool:
            results = list(pool.map(compact_job, jobs, chunksize=chunksize))
    else:
        results = [compact_job(job) for job in jobs]
    pathlib.Path(sys.argv[1]).write_text(json.dumps(results))
