"""Captures made by the alternate media platform, delivered to the Room Owner's Drive.

The platform captures the call itself: a host starts and stops capture through
the media SDK, selecting video, transcription or both. When an output is ready
the platform sends a signed `recording_completed` or `transcription_completed`
event. Suite then fetches the output with the project credential, stores it in
the owner's Drive next to the other output of the same capture, and notifies
them. Suite acknowledges the event only after its transaction commits, so a
receiver crash leaves the platform retrying. An output that can never be
stored (an invalid transcript, an owner without Drive) is recorded as failed
and acknowledged: the platform delivers a room's events in order, so an
unacknowledged one would hold back every later event of that room.
"""

import hashlib
import hmac
import json
import re
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

import frappe
import requests
from frappe import _

from suite import drive
from suite.meet import flock, media_route

MAX_EVENT_BYTES = 16 * 1024
MAX_RECORDING_BYTES = 3 * 1024**3 // 2
SIGNATURE_WINDOW_SECONDS = 120
OUTCOMES = ("complete", "partial", "failed")
RECEIPT_SERVICE = "Meet media recording"
MAX_TRANSCRIPT_CHARS = 8 * 1024**2
HEADER_PREFIX = "X-Flock"


def allowed(room) -> bool:
    """Whether a host may start recording in this room's alternate media call."""
    return bool(
        frappe.get_cached_doc("Meet Settings").enable_recording
        and not room.e2ee_enabled
        and drive.personal_root_for(room.owner)
    )


def transcription_allowed(room) -> bool:
    """Whether a host may also transcribe: the site attached a batch transcription worker."""
    config = frappe.conf.get("meet_media_platform") or {}
    return bool(config.get("transcription")) and allowed(room)


def receive(body: bytes, header) -> dict:
    """Verify one signed platform event and enqueue delivery for capture outputs."""
    event = _verified_event(body, header)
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
    if _receipt(output, capture):
        platform.call(f"{output.api}/ack", {"capture": capture})
        return {"ok": True}
    frappe.enqueue(
        "suite.meet.media_recording.deliver_event",
        queue="long",
        timeout=1800,
        job_id=output.receipt(capture),
        deduplicate=True,
        event=event,
    )
    return {"ok": True}


def deliver_event(event: dict) -> None:
    """Download and store one verified capture output in a background worker, then ack."""
    output = OUTPUTS.get(event.get("type"))
    if not output:
        return
    capture = event["capture"]
    platform = _Platform()
    drive.begin_drive_write()
    if not _receipt(output, capture):
        room = frappe.get_doc("Meet Room", event["room"])
        try:
            _deliver(output, platform, room, event)
        except frappe.DuplicateEntryError:
            frappe.db.rollback()
            if not _receipt(output, capture):
                raise
    frappe.db.commit()
    platform.call(f"{output.api}/ack", {"capture": capture})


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


def _receipt(output, capture: str) -> bool:
    return bool(frappe.db.exists("Integration Request", output.receipt(capture)))


def _deliver(output, platform, room, event):
    capture, outcome = event["capture"], event["outcome"]
    title = event.get("title") or room.title or room.name
    started = datetime.fromtimestamp(event.get("started_ms", 0) / 1000, UTC).replace(tzinfo=None)
    artifact = None
    if outcome != "failed" and event.get("artifact"):
        try:
            artifact = _store(output, platform, room, capture, outcome, title, started)
        except _Undeliverable as reason:
            frappe.log_error(f"Meet media {output.api} {capture} not delivered", str(reason))
    subject, detail = output.notice(title, outcome if artifact else "failed")
    drive.notify_user(room.owner, subject, detail=detail, node=artifact)
    receipt = frappe.get_doc(
        {
            "doctype": "Integration Request",
            "integration_request_service": RECEIPT_SERVICE,
            "status": "Completed" if artifact else "Failed",
            "request_id": capture,
            "reference_doctype": "Meet Room",
            "reference_docname": room.name,
            "output": json.dumps({"artifact": artifact, "outcome": outcome}),
        }
    )
    receipt.insert(ignore_permissions=True, set_name=output.receipt(capture))


def _store(output, platform, room, capture, outcome, title, started) -> str:
    from suite.meet.transcription.artifacts import capture_folder

    root = drive.personal_root_for(room.owner)
    if not root:
        raise _Undeliverable("The Room Owner has no Active Personal Drive root")
    receiver = frappe.session.user
    with tempfile.TemporaryDirectory(dir=frappe.get_site_path("private")) as directory:
        path = Path(directory) / output.file
        output.fetch(platform, capture, outcome, path)
        try:
            frappe.set_user(room.owner)
            parent = capture_folder(capture, root, title, started)
            with path.open("rb") as stream:
                return drive.store_file(
                    parent, output.file, stream, content_modified=started, read_only=output.read_only
                )
        finally:
            frappe.set_user(receiver)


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
