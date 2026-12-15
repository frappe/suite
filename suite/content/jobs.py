"""The layer's queued and scheduled jobs, for every app; the scheduler and the queue name them by these paths."""

import frappe

from suite.content import (
    checkpoints,
    conversions,
    convert,
    copies,
    log,
    scheduling,
    stage,
    suspect,
    touches,
    trimming,
    zipped,
)
from suite.content.editors import editors, spec_of

COMPACT = "suite.content.jobs.compact"
FOLLOW = "suite.content.jobs.follow"
JUDGE = "suite.content.jobs.judge"
DELETE_PURGED = "suite.content.jobs.delete_purged"
TRIM = "suite.content.jobs.trim"
CHECK_RENDER = "suite.content.jobs.check_render"
RENDER_OWED = "suite.content.jobs.render_owed"
CONVERT = "suite.content.jobs.convert_pending"
CONVERT_ONE = "suite.content.jobs.convert_one"
CONVERT_OPENED = "suite.content.jobs.convert_opened"
ZIP_BASE = "suite.content.jobs.zip_base"
REQUEST_EVERY_S = 60


def delete_purged(app: str, doc_id: str) -> None:
    """Delete a purged document's log, as its queued job."""
    log.delete_purged(app, doc_id)


def compact(app: str, doc_id: str) -> None:
    """Compact the document's log, as its queued job."""
    spec = spec_of(app)
    checkpoints.run(app, doc_id, spec.part_map, JUDGE)


def trim(app: str) -> None:
    """Run one app's trimming, as its queued job."""
    spec = spec_of(app)
    trimming.run(app, spec.part_map, spec.checker_build)


def trim_logs() -> None:
    """Hourly: one trimming job per app, which resumes where the last one stopped."""
    for app in editors():
        frappe.enqueue(
            TRIM,
            queue="long",
            timeout=trimming.TIMEOUT,
            job_id=f"suite-collab-trim-{app}",
            deduplicate=True,
            app=app,
        )


def queue_conversion() -> None:
    """Every few minutes: one conversion job for each app with old documents to convert."""
    for app, spec in editors().items():
        if spec.conversion is None or not convert.may_convert(app):
            continue

        frappe.enqueue(
            CONVERT,
            queue="long",
            timeout=convert.TIMEOUT,
            job_id=f"suite-convert-{app}",
            deduplicate=True,
            app=app,
        )


def convert_pending(app: str) -> None:
    """Convert the app's documents that have no log yet, as its queued job."""
    conversion = spec_of(app).conversion
    if conversion is not None and convert.may_convert(app):
        conversions.run_pending(app, conversion)


def convert_one(app: str, node: str) -> None:
    """Convert one imported document, as the job its import queues."""
    frappe.set_user("Administrator")
    conversion = spec_of(app).conversion
    if conversion is not None and convert.may_convert(app):
        conversions.run_one(app, conversion, node)


def request_conversion(app: str, node: str) -> None:
    """Ask for `node`'s conversion, paused or not, once someone opens it while it waits; at most once a minute."""
    key = f"suite-convert-opened-{app}-{node}"
    if (
        spec_of(app).conversion is None
        or frappe.cache.get_value(key)
        or not conversions.is_waiting(app, node)
    ):
        return

    frappe.cache.set_value(key, 1, expires_in_sec=REQUEST_EVERY_S)
    try:
        scheduling.enqueue(CONVERT_OPENED, key, timeout=convert.TIMEOUT, app=app, node=node)
    except Exception:
        frappe.log_error(title=f"Collab conversion: {app} request failed", message=node)


def convert_opened(app: str, node: str) -> None:
    """Convert a document someone opened, as its queued job.

    It runs as Administrator, as the scheduled run does, because the conversion keeps a version of the old
    body: a reader's open converts the document too, though the reader can't edit it.
    """
    frappe.set_user("Administrator")
    conversion = spec_of(app).conversion
    if conversion is not None:
        conversions.run_one(app, conversion, node, opened=True)


def follow(app: str, doc_id: str, column: str) -> None:
    """Run one due post-push follower, as its queued job."""
    touches.follow(app, doc_id, touches.FOLLOWERS[column])


def judge(app: str, doc_id: str) -> None:
    """Judge a suspect document, and ask for a compaction once it is settled."""
    spec = spec_of(app)
    verdict = suspect.judge(app, doc_id, spec.part_map, spec.checker_build)
    if verdict in {"clean", "quarantined"}:
        scheduling.request_if_due(app, doc_id, COMPACT)


def check_render(app: str, doc_id: str) -> None:
    """Check the document's newest whole staged render as its readable copy."""
    copies.check_staged(app, doc_id)


def request_render_check(app: str, doc_id: str) -> None:
    """Enqueue the document's copy check once."""
    scheduling.enqueue(CHECK_RENDER, f"suite-collab-render-{app}-{doc_id}", app=app, doc_id=doc_id)


def render_owed(app: str, doc_id: str) -> None:
    """Render the copy a write on the server owed, as its queued job."""
    copies.render_owed(app, doc_id)


def request_owed_copy(app: str, doc_id: str) -> None:
    """Enqueue the render of the copy a write on the server owed, once."""
    job_id = f"suite-collab-copy-{app}-{doc_id}"
    scheduling.request_job(RENDER_OWED, job_id, "Collab readable copy: render request failed", app, doc_id)


def zip_base(app: str, doc_id: str) -> None:
    """Store a compressed copy of the base the document opens from, as its queued job."""
    zipped.store_base(app, doc_id)


def request_zipped_base(app: str, doc_id: str) -> None:
    """Enqueue the storing of the document's compressed base, once."""
    job_id = f"suite-collab-zip-{app}-{doc_id}"
    scheduling.request_job(ZIP_BASE, job_id, "Collab gzipped base: request failed", app, doc_id)


def sweep() -> None:
    """Sweep every app's logs for due compactions, touches, staged renders to check and owed copies to render."""
    for app, spec in editors().items():
        scheduling.sweep(app, COMPACT, purge_method=DELETE_PURGED, judge_method=JUDGE)
        touches.sweep(app)
        if spec.readable_copy is None:
            continue

        for doc_id in stage.rendered_docs(app):
            request_render_check(app, doc_id)

        for doc_id in copies.owed_docs(app):
            request_owed_copy(app, doc_id)
