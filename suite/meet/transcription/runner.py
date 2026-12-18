"""Background job runner for Meet batch transcription via OpenAI-compatible gateway."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from datetime import timedelta

import frappe
from frappe.utils import get_datetime, now_datetime

from suite.meet.transcription import client
from suite.meet.transcription.client import TranscriptionError
from suite.meet.transcription.protocol import DEFAULT_TRANSCRIPTION_MODEL

LEASE_SECONDS = 300
TOKEN_REFRESH_SECONDS = 60
MAX_SLICE_SECONDS = 600


def enqueue(transcription_job: str, *, slice_token: str | None = None, start_index: int = 0) -> None:
    job_id = (
        f"meet-transcription:{transcription_job}:{slice_token}"
        if slice_token
        else f"meet-transcription:{transcription_job}"
    )
    frappe.enqueue(
        "suite.meet.transcription.runner.process_job",
        queue="long",
        job_id=job_id,
        deduplicate=True,
        transcription_job=transcription_job,
        start_index=start_index,
        timeout=1800,
        enqueue_after_commit=True,
    )


def _segment_result(segment: dict, text: str) -> dict:
    return {
        "source_id": segment["source_id"],
        "speaker_id": segment["speaker_id"],
        "speaker_name": segment["speaker_name"],
        "start_ms": segment["start_ms"],
        "end_ms": segment["end_ms"],
        "text": text,
    }


def _dedupe_gaps(gaps: list[dict]) -> list[dict]:
    return [
        dict(zip(("start_ms", "end_ms", "reason"), values, strict=True))
        for values in sorted({(g["start_ms"], g["end_ms"], g["reason"]) for g in gaps})
    ]


def _owns_lease(doc, token_hash: str) -> bool:
    return doc.status == "Processing" and hmac.compare_digest(doc.lease_token_hash or "", token_hash)


def process_job(transcription_job: str, start_index: int = 0) -> dict | None:
    from suite.meet.api.transcription import _checkpoint, _failure, _json, _locked, _notify, _publish

    doc = _locked(transcription_job)
    now = now_datetime()
    if doc.status != "Queued" or (doc.retry_at and get_datetime(doc.retry_at) > now):
        frappe.db.rollback()
        return None
    if doc.retention_deadline and get_datetime(doc.retention_deadline) <= now:
        result = _failure(doc, "source_expired", False)
        frappe.db.commit()
        return result

    lease_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(lease_token.encode()).hexdigest()
    doc.status = "Processing"
    doc.lease_worker = "frappe-worker"
    doc.lease_token_hash = token_hash
    doc.lease_expires_at = now + timedelta(seconds=LEASE_SECONDS)
    doc.processing_started_at = now
    doc.save(ignore_permissions=True)
    frappe.db.commit()

    manifest = _json(doc.manifest, {})
    model_cfg = _json(doc.model_configuration, {})
    model_id = (
        frappe.conf.get("transcription_model") or model_cfg.get("identifier") or DEFAULT_TRANSCRIPTION_MODEL
    )
    completed = {s["source_id"]: s for s in _json(doc.completed_segments, [])}
    slice_started = time.monotonic()

    try:
        authorized = {s["source_id"]: s for s in client.authorize_manifest(doc).get("segments", [])}
        authorized_at = time.monotonic()

        segments = manifest.get("segments", [])
        for idx in range(max(0, start_index), len(segments)):
            raw_segment = segments[idx]
            source_id = raw_segment["source_id"]
            if source_id in completed:
                continue

            if time.monotonic() - authorized_at >= TOKEN_REFRESH_SECONDS:
                authorized = {s["source_id"]: s for s in client.authorize_manifest(doc).get("segments", [])}
                authorized_at = time.monotonic()

            auth_segment = authorized.get(source_id)
            if not auth_segment:
                continue

            try:
                pcm = client.download_source(auth_segment)
                text = client.transcribe_pcm(
                    pcm,
                    sample_rate=auth_segment["sample_rate"],
                    model=model_id,
                )
            except TranscriptionError as err:
                if err.transient or err.code in (
                    "transcription_not_configured",
                    "transcription_api_rejected",
                ):
                    raise
            else:
                completed[source_id] = _segment_result(raw_segment, text)

            doc = _locked(transcription_job)
            if not _owns_lease(doc, token_hash):
                frappe.db.rollback()
                return None
            _checkpoint(doc, list(completed.values()))
            has_more = idx + 1 < len(segments)
            if has_more and time.monotonic() - slice_started >= MAX_SLICE_SECONDS:
                doc.status = "Queued"
                doc.attempts = 0
                doc.retry_at = now_datetime()
                doc.lease_token_hash = None
                doc.lease_expires_at = None
                doc.save(ignore_permissions=True)
                enqueue(transcription_job, slice_token=secrets.token_hex(8), start_index=idx + 1)
                frappe.db.commit()
                return {"status": "Queued"}
            doc.lease_expires_at = now_datetime() + timedelta(seconds=LEASE_SECONDS)
            doc.save(ignore_permissions=True)
            frappe.db.commit()
    except TranscriptionError as err:
        frappe.db.rollback()
        doc = _locked(transcription_job)
        if not _owns_lease(doc, token_hash):
            frappe.db.rollback()
            return None
        _checkpoint(doc, list(completed.values()))
        result = _failure(doc, err.code, err.transient)
        frappe.db.commit()
        return result
    except Exception:
        frappe.logger("meet_transcription").exception("Meet transcription job failed unexpectedly")
        frappe.db.rollback()
        doc = _locked(transcription_job)
        if not _owns_lease(doc, token_hash):
            frappe.db.rollback()
            return None
        _checkpoint(doc, list(completed.values()))
        result = _failure(doc, "processing_failed", True)
        frappe.db.commit()
        return result

    doc = _locked(transcription_job)
    if not _owns_lease(doc, token_hash):
        frappe.db.rollback()
        return None
    _checkpoint(doc, list(completed.values()))
    successful = _json(doc.completed_segments, [])
    successful_ids = {r["source_id"] for r in successful}
    missing = {
        s["source_id"]: s for s in manifest.get("segments", []) if s["source_id"] not in successful_ids
    }
    if not any(seg["text"].strip() for seg in successful) and (
        missing or manifest.get("gaps") or manifest.get("state") in ("failed", "partial")
    ):
        result = _failure(doc, "no_usable_segments", False)
        frappe.db.commit()
        return result

    all_gaps = _dedupe_gaps(
        manifest.get("gaps", [])
        + [
            {"start_ms": s["start_ms"], "end_ms": s["end_ms"], "reason": "transcription_failed"}
            for s in missing.values()
        ]
    )
    result = _publish(doc, successful, all_gaps, bool(all_gaps))
    _notify(doc)
    frappe.db.commit()
    return result
