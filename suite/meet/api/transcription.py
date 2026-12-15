"""Internal leased transcription queue. Workers authenticate separately from users."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from collections.abc import Callable
from datetime import timedelta

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, get_datetime, now_datetime

from suite import drive
from suite.meet.transcription import client
from suite.meet.transcription.protocol import (
    MODEL,
    render_transcript,
    validate_gaps,
    validate_manifest,
    validate_results,
)

LEASE_SECONDS = 300
RETRY_DELAYS = (60, 300, 1800)


def _authenticate():
    secret = frappe.conf.get("transcription_worker_secret") or ""
    supplied = frappe.get_request_header("X-Meet-Transcription-Authorization") or ""
    if len(secret) < 32 or not hmac.compare_digest(supplied, "Bearer " + secret):
        frappe.throw("Invalid transcription worker credentials", frappe.AuthenticationError)


def _locked(name: str) -> Document:
    return frappe.get_doc("Meet Transcription Job", name, for_update=True)


def _snapshot(name: str) -> Document:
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


def _token_matches(doc: Document, lease_token: str, worker_id: str) -> bool:
    return (
        doc.status in ("Ready", "Partial")
        and doc.lease_worker == worker_id
        and hmac.compare_digest(doc.lease_token_hash or "", hashlib.sha256(lease_token.encode()).hexdigest())
    )


def _completed_result(doc: Document) -> dict:
    return {"status": doc.status, "artifact": doc.artifact}


def _segments(doc: Document) -> dict[str, dict]:
    return {segment["source_id"]: segment for segment in _json(doc.completed_segments, [])}


def _update_job(job: Document, doc: Document) -> None:
    if job is not doc:
        job.update(doc.as_dict())


def _lease(job, lease_token, worker_id):
    if (
        job.status != "Processing"
        or job.lease_worker != worker_id
        or not job.lease_expires_at
        or get_datetime(job.lease_expires_at) <= now_datetime()
        or not hmac.compare_digest(
            job.lease_token_hash or "", hashlib.sha256(lease_token.encode()).hexdigest()
        )
    ):
        frappe.throw("Transcription lease expired or revoked", frappe.PermissionError)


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


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def queue_status() -> dict:
    _authenticate()
    return {"queue": queue_stats()}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def claim(worker_id: str) -> dict:
    _authenticate()
    if not isinstance(worker_id, str) or not 1 <= len(worker_id) <= 128:
        raise ValueError("Invalid worker identity")
    candidates = frappe.get_all(
        "Meet Transcription Job",
        filters={"status": "Queued", "retry_at": ["<=", now_datetime()]},
        order_by="creation asc",
        limit=10,
        pluck="name",
    )
    for name in candidates:
        job = _locked(name)
        if job.status != "Queued" or get_datetime(job.retry_at) > now_datetime():
            continue
        if get_datetime(job.retention_deadline) <= now_datetime():
            frappe.db.rollback()
            _failure(_snapshot(name), "source_expired", False)
            frappe.db.commit()
            continue
        token = secrets.token_urlsafe(32)
        job.status = "Processing"
        job.lease_worker = worker_id
        job.lease_token_hash = hashlib.sha256(token.encode()).hexdigest()
        job.lease_expires_at = now_datetime() + timedelta(seconds=LEASE_SECONDS)
        job.processing_started_at = now_datetime()
        job.save(ignore_permissions=True)
        completed = _json(job.completed_segments, [])
        return {
            "job": job.name,
            "capture": job.capture,
            "lease_token": token,
            "lease_expires_at": _iso(job.lease_expires_at),
            "model": _json(job.model_configuration, {}),
            "hints": _json(job.recognition_hints, {}),
            "manifest": client.authorize_manifest(job),
            "completed_segments": completed,
            "processed_source_ids": [s["source_id"] for s in completed],
            "queue": queue_stats(),
            "queue_wait_seconds": max(
                0, (now_datetime() - get_datetime(job.queued_at or job.creation)).total_seconds()
            ),
        }
    return {"job": None, "queue": queue_stats()}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def heartbeat(
    job: str,
    lease_token: str,
    worker_id: str,
    segments: list | str | None = None,
    processed_source_ids: list | str | None = None,
) -> dict:
    _authenticate()
    doc = _locked(job)
    _lease(doc, lease_token, worker_id)
    _checkpoint(doc, segments, processed_source_ids)
    doc.lease_expires_at = now_datetime() + timedelta(seconds=LEASE_SECONDS)
    doc.save(ignore_permissions=True)
    return {"lease_expires_at": _iso(doc.lease_expires_at), "manifest": client.authorize_manifest(doc)}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def complete(
    job: str,
    lease_token: str,
    worker_id: str,
    segments: list | str,
    gaps: list | str | None = None,
    partial: bool = False,
    processed_source_ids: list | str | None = None,
) -> dict:
    _authenticate()
    while True:
        snapshot = _snapshot(job)
        if _token_matches(snapshot, lease_token, worker_id):
            return _completed_result(snapshot)
        _lease(snapshot, lease_token, worker_id)
        baseline = _segments(snapshot)
        _checkpoint(snapshot, segments, processed_source_ids)
        manifest = _json(snapshot.manifest, {})
        successful = _json(snapshot.completed_segments, [])
        missing = {
            s["source_id"]: s
            for s in manifest["segments"]
            if s["source_id"] not in {r["source_id"] for r in successful}
        }
        provided = validate_gaps(_json(gaps, []))
        if not any(segment["text"].strip() for segment in successful) and (
            missing
            or manifest.get("gaps")
            or provided
            or partial
            or manifest.get("state") in ("failed", "partial")
        ):
            return _failure(
                snapshot,
                "no_usable_segments",
                False,
                lease=(lease_token, worker_id),
                checkpoint=(segments, processed_source_ids),
                baseline=baseline,
            )
        all_gaps = (
            manifest.get("gaps", [])
            + provided
            + [
                {"start_ms": s["start_ms"], "end_ms": s["end_ms"], "reason": "transcription_failed"}
                for s in missing.values()
            ]
        )
        all_gaps = [
            dict(zip(("start_ms", "end_ms", "reason"), values, strict=True))
            for values in sorted({(g["start_ms"], g["end_ms"], g["reason"]) for g in all_gaps})
        ]
        partial = bool(all_gaps) or bool(partial)
        artifact = _publish(snapshot, successful, all_gaps, partial)
        try:
            doc = _locked(job)
            if _token_matches(doc, lease_token, worker_id):
                frappe.db.rollback()
                return _completed_result(doc)
            _lease(doc, lease_token, worker_id)
            if _segments(doc) != baseline:
                frappe.db.rollback()
                continue
            _checkpoint(doc, segments, processed_source_ids)
            doc.capture_folder = snapshot.capture_folder
            result = _record_publication(doc, artifact, all_gaps, partial)
        except BaseException:
            frappe.db.rollback()
            raise
        _notify(doc)
        return result


def _publish(doc: Document, segments: list, gaps: list, partial: bool) -> str:
    from suite.meet.transcription.artifacts import publish

    return publish(doc, render_transcript(segments, gaps, partial))


def _record_publication(doc: Document, artifact: str, gaps: list, partial: bool) -> dict:
    doc.artifact = artifact
    doc.status = "Partial" if partial else "Ready"
    doc.gaps = json.dumps(gaps)
    doc.ready_at = now_datetime()
    doc.save(ignore_permissions=True)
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


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def fail(
    job: str,
    lease_token: str,
    worker_id: str,
    code: str,
    transient: bool = True,
    segments: list | str | None = None,
    gaps: list | str | None = None,
    processed_source_ids: list | str | None = None,
) -> dict:
    _authenticate()
    return _failure(
        _snapshot(job),
        code,
        bool(transient),
        lease=(lease_token, worker_id),
        checkpoint=(segments, processed_source_ids),
    )


def _failure(
    job: Document,
    code: str,
    transient: bool,
    *,
    lease: tuple[str, str] | None = None,
    checkpoint: tuple[list | str | None, list | str | None] | None = None,
    baseline: dict[str, dict] | None = None,
) -> dict:
    failure_code = (
        code if isinstance(code, str) and re.fullmatch(r"[a-z_]{1,64}", code) else "processing_failed"
    )
    snapshot = _snapshot(job.name) if lease is None else job
    while True:
        if lease is not None:
            _lease(snapshot, *lease)
        if baseline is None:
            baseline = _segments(snapshot)
        if checkpoint is not None:
            _checkpoint(snapshot, *checkpoint)
        retry = (
            transient
            and cint(snapshot.attempts) < 3
            and get_datetime(snapshot.retention_deadline) > now_datetime()
        )
        segments = _json(snapshot.completed_segments, [])
        gaps = None
        artifact = None
        if not retry and any(segment["text"].strip() for segment in segments):
            manifest = _json(snapshot.manifest, {})
            ids = {segment["source_id"] for segment in segments}
            gaps = manifest.get("gaps", []) + [
                {"start_ms": s["start_ms"], "end_ms": s["end_ms"], "reason": "transcription_failed"}
                for s in manifest["segments"]
                if s["source_id"] not in ids
            ]
            try:
                artifact = _publish(snapshot, segments, gaps, True)
            except Exception:
                frappe.db.rollback()
                failure_code = "publication_failed"
                frappe.logger("meet_transcription").error("Partial transcript publication failed")
        try:
            doc = _locked(snapshot.name)
            if (lease is not None and _token_matches(doc, *lease)) or (
                lease is None and doc.status in ("Ready", "Partial")
            ):
                frappe.db.rollback()
                _update_job(job, doc)
                return _completed_result(doc)
            if lease is not None:
                _lease(doc, *lease)
            if _segments(doc) != baseline:
                frappe.db.rollback()
                snapshot, baseline = _snapshot(snapshot.name), None
                continue
            if lease is not None and checkpoint is not None:
                _checkpoint(doc, *checkpoint)
            elif lease is None:
                doc.completed_segments = snapshot.completed_segments
                doc.manifest = snapshot.manifest
        except BaseException:
            frappe.db.rollback()
            raise
        capture_was_active = snapshot.status == "Capturing"
        doc.attempts = cint(doc.attempts)
        doc.failure_code = failure_code
        doc.lease_expires_at = None
        doc.lease_token_hash = None
        if artifact is None and capture_was_active:
            doc.participant_revision = cint(doc.participant_revision) + 1
        if artifact is not None:
            doc.capture_folder = snapshot.capture_folder
            result = _record_publication(doc, artifact, gaps or [], True)
            _notify(doc)
        elif transient and doc.attempts < 3 and get_datetime(doc.retention_deadline) > now_datetime():
            doc.retry_at = now_datetime() + timedelta(seconds=RETRY_DELAYS[doc.attempts])
            doc.attempts += 1
            doc.status = "Queued"
            doc.save(ignore_permissions=True)
            result = {"status": doc.status, "retry_at": _iso(doc.retry_at)}
        else:
            doc.status = "Failed"
            doc.save(ignore_permissions=True)
            result = {"status": doc.status, "retry_at": None}
            _notify(doc)
            if capture_was_active:
                from suite.meet.transcription.capture import finish_capture_state

                finish_capture_state(doc)
        _update_job(job, doc)
        return result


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
            _maintenance_job(name, reconcile_capture, reconcile_purged_artifact)
        except Exception:
            frappe.db.rollback()
            frappe.logger("meet_transcription").warning("Transcription maintenance deferred")


def _maintenance_job(
    name: str,
    reconcile_capture: Callable[[Document], None],
    reconcile_purged_artifact: Callable[[Document], None],
) -> None:
    doc = _locked(name)
    now = now_datetime()
    expired = get_datetime(doc.retention_deadline) <= now
    failure = None
    if expired and doc.status in ("Capturing", "Queued", "Processing"):
        failure = ("source_expired", False)
    elif doc.status == "Capturing":
        reconcile_capture(doc)
    elif doc.status == "Processing" and get_datetime(doc.lease_expires_at) <= now:
        failure = ("worker_lost", True)
    frappe.db.commit()
    if failure:
        _failure(_snapshot(name), *failure)
        frappe.db.commit()
    doc = _locked(name)
    reconcile_purged_artifact(doc)
    frappe.db.commit()
    doc = _snapshot(name)
    delete_source = not doc.source_deleted and (doc.status in ("Ready", "Partial", "Deleted") or expired)
    if delete_source and doc.status in ("Capturing", "Queued", "Processing"):
        _failure(_snapshot(name), "source_expired", False)
        frappe.db.commit()
        doc = _snapshot(name)
    if delete_source:
        frappe.db.commit()
        client.recorder(doc.capture, doc.meet_room, "delete")
        doc = _locked(name)
        doc.source_deleted = 1
        doc.save(ignore_permissions=True)
    else:
        doc = _locked(name)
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
