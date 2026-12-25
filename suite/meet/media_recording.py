"""Captures made by the alternate media platform, delivered to the Room Owner's Drive.

The platform captures the call itself: a host starts and stops capture through
the media SDK, selecting video, transcription or both. When an output is ready
the platform sends a signed `recording_completed` or `transcription_completed`
event. Suite verifies the signature, records a durable `Queued` receipt, and
enqueues a `long` background job to fetch the output with the project
credential, store it in the owner's Drive next to the other output of the same
capture, notify them, and acknowledge the platform only after its transaction
commits. A periodic sweep re-enqueues stale `Queued` receipts if a worker
crashes or hits a transient error. An output that can never be stored (an
invalid transcript, an oversized or malformed recording, an owner without
Drive) is recorded as `Failed` and acknowledged so it does not hold back later
events for that room.
"""

import hashlib
import hmac
import json
import re
import tempfile
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import frappe
import requests
from frappe import _
from frappe.utils import cint, get_system_timezone

from suite import drive
from suite.meet import flock, media_route

MAX_EVENT_BYTES = 16 * 1024
MAX_RECORDING_BYTES = 3 * 1024**3 // 2
MINIMUM_FREE_BYTES = 68_701_880
SIGNATURE_WINDOW_SECONDS = 120
OUTCOMES = ("complete", "partial", "failed")
RECEIPT_SERVICE = "Meet media recording"
MAX_TRANSCRIPT_CHARS = 8 * 1024**2
HEADER_PREFIX = "X-Flock"


def _base_allowed(room) -> str | None:
    if not (frappe.get_cached_doc("Meet Settings").enable_recording and not room.e2ee_enabled):
        return None
    return drive.personal_root_for(room.owner) or None


def allowed(room) -> bool:
    """Whether a host may start recording in this room's alternate media call."""
    root = _base_allowed(room)
    if not root:
        return False
    try:
        usage = drive.get_storage_usage(root)
        quota = cint(usage["effective_quota"])
        return not quota or quota - cint(usage["used_bytes"]) >= MINIMUM_FREE_BYTES
    except drive.DriveError:
        return False


def transcription_allowed(room) -> bool:
    """Whether a host may also transcribe: the site attached a batch transcription worker."""
    return bool(media_route.options().get("transcription")) and bool(_base_allowed(room))


def _enqueue_delivery(output, capture: str, payload: dict) -> None:
    frappe.enqueue(
        "suite.meet.media_recording.deliver_event",
        queue="long",
        timeout=1800,
        job_id=output.receipt(capture),
        deduplicate=True,
        payload=payload,
    )


def receive(body: bytes, header) -> dict:
    """Verify one signed platform event, persist a Queued receipt, and enqueue delivery."""
    event = _verified_event(body, header)
    if event.get("type") in ("participant_joined", "participant_left"):
        media_route.set_away(event["room"], event["subject"], event["type"] == "participant_left")
        return {"ok": True}
    output = OUTPUTS.get(event.get("type"))
    if not output:
        return {"ok": True}
    platform = _Platform()
    capture = event.get("capture")
    if (
        event.get("project") != platform.project
        or not isinstance(capture, str)
        or not re.fullmatch(r"[a-f0-9]{32}", capture)
        or event.get("outcome") not in OUTCOMES
        or not isinstance(event.get("room"), str)
        or not frappe.db.exists("Meet Room", event["room"])
    ):
        _invalid()
    status = _receipt_status(output, capture)
    if status in ("Completed", "Failed"):
        platform.call(f"{output.api}/ack", {"capture": capture})
        return {"ok": True}
    if status is None:
        receipt = frappe.get_doc(
            {
                "doctype": "Integration Request",
                "integration_request_service": RECEIPT_SERVICE,
                "status": "Queued",
                "request_id": capture,
                "reference_doctype": "Meet Room",
                "reference_docname": event["room"],
                "data": json.dumps(event),
            }
        )
        try:
            receipt.insert(ignore_permissions=True, set_name=output.receipt(capture))
        except frappe.DuplicateEntryError:
            frappe.db.rollback()
            if _receipt_status(output, capture) in ("Completed", "Failed"):
                platform.call(f"{output.api}/ack", {"capture": capture})
                return {"ok": True}
    frappe.db.commit()
    _enqueue_delivery(output, capture, event)
    return {"ok": True}


def deliver_event(payload: dict) -> None:
    """Download and store one verified capture output in a background worker, then ack."""
    output = OUTPUTS.get(payload.get("type"))
    if not output:
        return
    capture = payload["capture"]
    platform = _Platform()
    drive.begin_drive_write()
    if _receipt_status(output, capture) not in ("Completed", "Failed"):
        room = frappe.get_doc("Meet Room", payload["room"])
        _deliver(output, platform, room, payload)
    frappe.db.commit()
    platform.call(f"{output.api}/ack", {"capture": capture})


def retry_queued_deliveries() -> None:
    """Re-enqueue durable Queued capture deliveries that stalled or failed transiently."""
    cutoff = datetime.now(UTC).replace(tzinfo=None) - timedelta(minutes=2)
    rows = frappe.get_all(
        "Integration Request",
        filters={
            "integration_request_service": RECEIPT_SERVICE,
            "status": "Queued",
            "modified": ["<", cutoff],
        },
        fields=["name", "request_id", "data"],
        limit=50,
    )
    for row in rows:
        if not row.data:
            continue
        try:
            payload = json.loads(row.data)
        except ValueError:
            continue
        output = OUTPUTS.get(payload.get("type"))
        capture = payload.get("capture")
        if output and isinstance(capture, str):
            _enqueue_delivery(output, capture, payload)


def _verified_event(body: bytes, header) -> dict:
    if len(body) > MAX_EVENT_BYTES:
        _invalid()
    secret = _webhook_secret()
    timestamp = header(f"{HEADER_PREFIX}-Timestamp") or ""
    signature = header(f"{HEADER_PREFIX}-Signature") or ""
    if (
        not signature
        or not re.fullmatch(r"[0-9]{1,12}", timestamp)
        or abs(time.time() - int(timestamp)) > SIGNATURE_WINDOW_SECONDS
    ):
        _invalid()
    expected = hmac.new(secret, timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(signature, expected):
        _invalid()
    try:
        event = json.loads(body)
    except ValueError:
        _invalid()
    if not isinstance(event, dict):
        _invalid()
    return event


def _webhook_secret() -> bytes:
    secret = (flock.webhook_secret() or "").encode()
    if len(secret) < 32:
        frappe.throw(_("Meet media events are not configured"), frappe.PermissionError)
    return secret


def _invalid():
    frappe.throw(_("Invalid media platform event"), frappe.PermissionError)


class _Undeliverable(Exception):
    """The output can never be stored; retrying the event would not change that."""


def _receipt_status(output, capture: str) -> str | None:
    return frappe.db.get_value("Integration Request", output.receipt(capture), "status")


def _deliver(output, platform, room, event):
    capture, outcome = event["capture"], event["outcome"]
    title = event.get("title") or room.title or room.name
    site_zone = ZoneInfo(get_system_timezone())
    started = datetime.fromtimestamp(event.get("started_ms", 0) / 1000, site_zone).replace(tzinfo=None)
    artifact = None
    if outcome != "failed" and event.get("artifact"):
        try:
            artifact = _store(output, platform, room, capture, outcome, title, started)
        except _Undeliverable as reason:
            frappe.log_error(f"Meet media {output.api} {capture} not delivered", str(reason))
    subject, detail = output.notice(title, outcome if artifact else "failed")
    drive.notify_user(room.owner, subject, detail=detail, node=artifact)
    receipt_name = output.receipt(capture)
    final_status = "Completed" if artifact else "Failed"
    encoded_output = json.dumps({"artifact": artifact, "outcome": outcome})
    if frappe.db.exists("Integration Request", receipt_name):
        frappe.db.set_value(
            "Integration Request",
            receipt_name,
            {"status": final_status, "output": encoded_output},
        )
    else:
        receipt = frappe.get_doc(
            {
                "doctype": "Integration Request",
                "integration_request_service": RECEIPT_SERVICE,
                "status": final_status,
                "request_id": capture,
                "reference_doctype": "Meet Room",
                "reference_docname": room.name,
                "output": encoded_output,
            }
        )
        receipt.insert(ignore_permissions=True, set_name=receipt_name)
    if output.api == "transcription" and artifact:
        from suite.meet import summary

        try:
            summary.request(capture, artifact, room.owner, title, partial=outcome == "partial")
        except Exception:
            frappe.logger("meet_summary").warning("Could not queue summary for %s", capture)


def _store(output, platform, room, capture, outcome, title, started) -> str:
    root = drive.personal_root_for(room.owner)
    if not root:
        raise _Undeliverable("The Room Owner has no Active Personal Drive root")
    receiver = frappe.session.user
    with tempfile.TemporaryDirectory(dir=frappe.get_site_path("private")) as directory:
        path = Path(directory) / output.file
        output.fetch(platform, capture, outcome, path)
        try:
            frappe.set_user(room.owner)
            parent = _capture_folder(capture, root, title, started)
            with path.open("rb") as stream:
                return drive.store_file(
                    parent, output.file, stream, content_modified=started, read_only=output.read_only
                )
        finally:
            frappe.set_user(receiver)


def _capture_folder(capture: str, root: str, title: str, started: datetime) -> str:
    name = "".join(c for c in title if c not in "/\\\x00").strip()[:120] or "Meet"
    display = f"{name} - {started.strftime('%Y-%m-%d %H-%M')} - {capture[:10]}"
    return drive.ensure_folder(drive.ensure_folder(root, "Meet"), display)


def _fetch_recording(platform, capture, outcome, path: Path):
    platform.download(capture, outcome, path)


def _fetch_transcript(platform, capture, outcome, path: Path):
    artifact = platform.call("transcription/artifact", {"capture": capture})
    if not isinstance(artifact, dict) or artifact.get("state") != outcome:
        raise _Undeliverable(f"The transcript does not match the {outcome} capture")
    text = artifact.get("text")
    if not isinstance(text, str) or not text.strip():
        raise _Undeliverable("The transcript is empty")
    if len(text) > MAX_TRANSCRIPT_CHARS:
        raise _Undeliverable(f"The transcript has {len(text)} characters")
    path.write_bytes(text.encode("utf-8"))


def _recording_notice(title, outcome) -> tuple[str, str | None]:
    if outcome == "complete":
        return _("Your recording of {0} is ready").format(title), None
    if outcome == "partial":
        return (
            _("Your partial recording of {0} is ready").format(title),
            _("Some portions could not be captured."),
        )
    return (
        _("Your recording of {0} could not be processed").format(title),
        _("No recording was added to Drive."),
    )


def _transcript_notice(title, outcome) -> tuple[str, str | None]:
    if outcome == "complete":
        return _("Your transcript of {0} is ready").format(title), None
    if outcome == "partial":
        return (
            _("Your partial transcript of {0} is ready").format(title),
            _("Speech may be missing within the marked intervals."),
        )
    return (
        _("Your transcript of {0} could not be processed").format(title),
        _("No transcript was added to Drive."),
    )


class _Output:
    def __init__(self, api, file, prefix, fetch, notice, read_only):
        self.api, self.file, self.prefix = api, file, prefix
        self.fetch, self.notice, self.read_only = fetch, notice, read_only

    def receipt(self, capture: str) -> str:
        return f"{self.prefix}-{capture}"


OUTPUTS = {
    "recording_completed": _Output(
        "recording", "Recording.mp4", "meet-media-recording", _fetch_recording, _recording_notice, False
    ),
    "transcription_completed": _Output(
        "transcription",
        "Original Transcript.txt",
        "meet-media-transcript",
        _fetch_transcript,
        _transcript_notice,
        True,
    ),
}


class _Platform:
    """Project-scoped calls to the media platform's recording API."""

    def __init__(self):
        self.client = flock.get_client()
        self.project = self.client.connection["flock_project"]
        self.url = media_route.endpoint(self.client.connection["flock_url"])
        if not self.url:
            media_route.unavailable()

    def call(self, operation, payload):
        return media_route.flock_call(self.project, operation, payload)

    def download(self, capture, outcome, path: Path) -> int:
        credential = self.client.connection[flock.SECRET]
        try:
            with requests.post(
                f"{self.url}/v1/recording/artifact",
                json={"capture": capture},
                headers={"Authorization": f"Bearer {credential}"},
                stream=True,
                timeout=(2, 30),
                allow_redirects=False,
            ) as response:
                state = response.headers.get(f"{HEADER_PREFIX}-Recording-State")
                if response.status_code != 200:
                    if 400 <= response.status_code < 500 and response.status_code not in (408, 429):
                        raise _Undeliverable(f"Recording artifact refused with HTTP {response.status_code}")
                    media_route.unavailable()
                if response.headers.get("Content-Type") != "video/mp4":
                    raise _Undeliverable("Recording artifact is not video/mp4")
                if state != outcome:
                    raise _Undeliverable(f"Recording state {state!r} does not match {outcome!r}")
                expected = int(response.headers.get("Content-Length") or 0)
                if not 0 < expected <= MAX_RECORDING_BYTES:
                    raise _Undeliverable(f"Recording size {expected} bytes is out of bounds")
                size = 0
                with path.open("xb") as output:
                    for chunk in response.iter_content(1024 * 1024):
                        size += len(chunk)
                        if size > expected:
                            raise _Undeliverable("Recording stream exceeded Content-Length")
                        output.write(chunk)
                if size == expected:
                    return size
        except (requests.RequestException, ValueError):
            pass
        finally:
            credential = None
        media_route.unavailable()
