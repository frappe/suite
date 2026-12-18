"""Meet batch transcription lifecycle, retries, and maintenance."""

from __future__ import annotations

import json
from datetime import timedelta

import frappe
from frappe import _
from frappe.utils import cint, get_datetime, now_datetime

from suite import drive
from suite.meet.transcription import client, runner
from suite.meet.transcription.protocol import (
    render_transcript,
    validate_results,
)

RETRY_DELAYS = (60, 300, 1800)


def _locked(name):
    frappe.db.sql("select name from `tabMeet Transcription Job` where name=%s for update", name)
    return frappe.get_doc("Meet Transcription Job", name)


def _json(value, default):
    return frappe.parse_json(value) if value else default


def _local(value):
    from zoneinfo import ZoneInfo

    parsed = get_datetime(value)
    return (
        parsed.astimezone(ZoneInfo(frappe.utils.get_system_timezone())).replace(tzinfo=None)
        if parsed.tzinfo
        else parsed
    )


def _iso(value):
    from datetime import UTC
    from zoneinfo import ZoneInfo

    return (
        get_datetime(value)
        .replace(tzinfo=ZoneInfo(frappe.utils.get_system_timezone()))
        .astimezone(UTC)
        .isoformat()
    )


def _checkpoint(job, segments=None, processed_source_ids=None):
    if segments is None:
        return
    incoming = validate_results(_json(segments, []), _json(job.manifest, {}))
    if processed_source_ids is not None and set(_json(processed_source_ids, [])) != {
        s["source_id"] for s in incoming
    }:
        raise ValueError("Processed transcription sources do not match results")
    previous = {s["source_id"]: s for s in _json(job.completed_segments, [])}
    for segment in incoming:
        if segment["source_id"] in previous and previous[segment["source_id"]] != segment:
            raise ValueError("Completed transcription source cannot change")
        previous[segment["source_id"]] = segment
    job.completed_segments = json.dumps(list(previous.values()))


def queue_stats():
    now = now_datetime()
    rows = frappe.get_all(
        "Meet Transcription Job",
        filters={"status": ["in", ["Queued", "Processing"]]},
        fields=["status", "audio_seconds", "creation", "queued_at", "lease_expires_at"],
    )
    queued = [r for r in rows if r.status == "Queued"]
    window = now - timedelta(seconds=300)
    incoming = frappe.get_all(
        "Meet Transcription Job", filters={"queued_at": [">=", window]}, fields=["audio_seconds"]
    )
    completed = frappe.get_all(
        "Meet Transcription Job", filters={"ready_at": [">=", window]}, fields=["audio_seconds"]
    )

    return {
        "incoming_audio_seconds_per_second": sum(r.audio_seconds or 0 for r in incoming) / 300,
        "completed_audio_seconds_per_second": sum(r.audio_seconds or 0 for r in completed) / 300,
        "jobs": len(queued),
        "audio_seconds": sum(r.audio_seconds or 0 for r in queued),
        "oldest_age_seconds": max(
            [max(0, (now - get_datetime(r.queued_at or r.creation)).total_seconds()) for r in queued] or [0]
        ),
        "stalled_jobs": sum(
            r.status == "Processing" and (not r.lease_expires_at or get_datetime(r.lease_expires_at) < now)
            for r in rows
        ),
    }


def _publish(doc, segments, gaps, partial):
    from suite.meet import summary
    from suite.meet.transcription.artifacts import publish

    doc.artifact = publish(doc, render_transcript(segments, gaps, partial))
    doc.status = "Partial" if partial else "Ready"
    doc.gaps = json.dumps(gaps)
    doc.ready_at = now_datetime()
    doc.save(ignore_permissions=True)
    try:
        summary.request(
            doc.capture,
            doc.artifact,
            doc.room_owner,
            doc.room_title or doc.meet_room,
            partial=bool(partial),
        )
    except Exception:
        frappe.logger("meet_summary").warning("Could not queue summary for %s", doc.capture)
    return {
        "status": doc.status,
        "artifact": doc.artifact,
        "capture_end_to_ready_seconds": max(
            0,
            (
                now_datetime() - _local(_json(doc.manifest, {}).get("ended_at") or doc.capture_started_at)
            ).total_seconds(),
        ),
    }


def _failure(doc, code, transient):
    import re

    capture_was_active = doc.status == "Capturing"

    doc.attempts = cint(doc.attempts)
    doc.failure_code = (
        code if isinstance(code, str) and re.fullmatch(r"[a-z_]{1,64}", code) else "processing_failed"
    )
    doc.lease_expires_at = None
    doc.lease_token_hash = None
    if transient and doc.attempts < 3 and get_datetime(doc.retention_deadline) > now_datetime():
        doc.retry_at = now_datetime() + timedelta(seconds=RETRY_DELAYS[doc.attempts])
        doc.attempts += 1
        doc.status = "Queued"
    else:
        segments = _json(doc.completed_segments, [])
        if any(segment["text"].strip() for segment in segments):
            manifest = _json(doc.manifest, {})
            ids = {s["source_id"] for s in segments}
            gaps = manifest.get("gaps", []) + [
                {"start_ms": s["start_ms"], "end_ms": s["end_ms"], "reason": "transcription_failed"}
                for s in manifest["segments"]
                if s["source_id"] not in ids
            ]
            before_publication = doc.as_dict()
            frappe.db.savepoint("partial_transcript_publication")
            try:
                result = _publish(doc, segments, gaps, True)
            except Exception:
                frappe.db.rollback(save_point="partial_transcript_publication")
                doc.update(before_publication)
                doc.failure_code = "publication_failed"
                frappe.logger("meet_transcription").error("Partial transcript publication failed")
            else:
                _notify(doc)
                return result
        doc.status = "Failed"
    if capture_was_active:
        doc.participant_revision = cint(doc.participant_revision) + 1
    doc.save(ignore_permissions=True)
    if doc.status == "Failed":
        _notify(doc)
    if capture_was_active:
        from suite.meet.transcription.capture import finish_capture_state

        finish_capture_state(doc)
    return {"status": doc.status, "retry_at": _iso(doc.retry_at) if doc.status == "Queued" else None}


@frappe.whitelist(methods=["POST"])
def operator_retry(job: str) -> dict:
    frappe.only_for("System Manager")
    doc = _locked(job)
    if doc.status != "Failed" or doc.source_deleted or get_datetime(doc.retention_deadline) <= now_datetime():
        frappe.throw("Transcription source is no longer retryable")
    doc.status = "Queued"
    doc.retry_at = now_datetime()
    doc.attempts = 0
    doc.save(ignore_permissions=True)
    runner.enqueue(doc.name)
    return {"status": "Queued"}


def maintenance():
    """Recover abandoned leases, enqueue finalized sources and purge."""
    from suite.meet.transcription.artifacts import reconcile_purged_artifact
    from suite.meet.transcription.capture import reconcile_capture

    jobs = frappe.db.sql(
        """
        SELECT job.name
        FROM `tabMeet Transcription Job` job
        LEFT JOIN `tabDrive Node` node ON node.name = job.artifact
        WHERE job.status IN ('Capturing', 'Queued', 'Processing', 'Deleted')
           OR job.source_deleted = 0
           OR (job.artifact IS NOT NULL AND job.artifact <> '' AND node.name IS NULL)
        """,
        pluck=True,
    )
    for name in jobs:
        try:
            doc = _locked(name)
            now = now_datetime()
            expired = get_datetime(doc.retention_deadline) <= now
            if expired and doc.status in ("Capturing", "Queued", "Processing"):
                _failure(doc, "source_expired", False)
            if doc.status == "Capturing":
                reconcile_capture(doc)
            elif doc.status == "Processing" and get_datetime(doc.lease_expires_at) <= now:
                _failure(doc, "worker_lost", True)
            if doc.status == "Queued" and (not doc.retry_at or get_datetime(doc.retry_at) <= now):
                runner.enqueue(doc.name)
            # Persist processing recovery independently of notification and
            # recorder cleanup. Either downstream service may be unavailable.
            frappe.db.commit()
            doc = _locked(name)
            reconcile_purged_artifact(doc)
            if not doc.source_deleted and (
                doc.status in ("Ready", "Partial", "Deleted") or get_datetime(doc.retention_deadline) <= now
            ):
                if doc.status in ("Capturing", "Queued", "Processing"):
                    _failure(doc, "source_expired", False)
                client.recorder(doc.capture, doc.meet_room, "delete")
                doc.source_deleted = 1
                doc.save(ignore_permissions=True)
            if doc.status == "Deleted" and doc.source_deleted:
                capture = frappe.db.get_value(
                    "Meet Recording",
                    doc.capture,
                    ["name", "video_enabled", "artifact", "status"],
                    as_dict=True,
                )
                if capture and (
                    not capture.video_enabled
                    or (
                        capture.status in ("Ready", "Partial", "Failed", "Cancelled")
                        and (not capture.artifact or not frappe.db.exists("Drive Node", capture.artifact))
                    )
                ):
                    frappe.delete_doc("Meet Recording", capture.name, ignore_permissions=True)
                frappe.delete_doc("Meet Transcription Job", doc.name, ignore_permissions=True)
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.logger("meet_transcription").warning("Transcription maintenance deferred")


def _notify(doc):
    if doc.status == "Ready":
        subject, detail = _("Your Meet transcript is ready"), None
    elif doc.status == "Partial":
        subject = _("Your partial Meet transcript is ready")
        detail = _("Missing intervals are marked in the transcript.")
    else:
        subject = _("Your Meet transcript could not be processed")
        detail = _("No usable transcript was produced.")
    drive.notify_user(doc.room_owner, subject, detail=detail, node=doc.artifact or None)
