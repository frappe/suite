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
from suite.drive.framework import begin_drive_write
from suite.meet import media_route

MAX_EVENT_BYTES = 16 * 1024
# Above the platform's own default allowance (a whole Capture, about 1.3 GiB).
MAX_RECORDING_BYTES = 3 * 1024**3 // 2
SIGNATURE_WINDOW_SECONDS = 120
OUTCOMES = ("complete", "partial", "failed")
RECEIPT_SERVICE = "Meet media recording"
MAX_TRANSCRIPT_CHARS = 8 * 1024**2
# Deployments built before the platform rename still send the older header prefix.
HEADER_PREFIXES = ("X-Flock", "X-Jetbridge")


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
    """Verify one signed platform event and deliver it when it completes a capture output."""
    event = _verified_event(body, header)
    output = OUTPUTS.get(event.get("type"))
    if not output:
        return {"ok": True}
    # The recording and the transcript of one capture arrive on separate platform
    # streams, concurrently. READ COMMITTED lets the one that waited on the room
    # lock see the other's capture folder and receipt; Drive writes need it anyway.
    begin_drive_write()
    config = frappe.conf.get("meet_media_platform") or {}
    capture = event.get("capture")
    if (
        event.get("project") != config.get("project")
        or not isinstance(capture, str)
        or not re.fullmatch(r"[a-f0-9]{32}", capture)
        or event.get("outcome") not in OUTCOMES
        or not isinstance(event.get("room"), str)
        or not frappe.db.exists("Meet Room", event["room"])
    ):
        _invalid()
    room = frappe.get_doc("Meet Room", event["room"])
    # Platform retries overlap a slow delivery. The room lock serializes them so
    # the second one observes the first one's receipt.
    room.lock_for_update()
    platform = _Platform(config)
    if not _receipt(output, capture):
        _deliver(output, platform, room, event)
    frappe.db.commit()
    platform.call(f"{output.api}/ack", {"capture": capture})
    return {"ok": True}


def configure_webhook(url: str) -> dict:
    """Point the project's platform events at `url`, signed with the configured key."""
    config = frappe.conf.get("meet_media_platform") or {}
    platform = _Platform(config)
    return platform.call("webhooks", {"url": url, "secret": _webhook_secret(config).decode()})


def _verified_event(body: bytes, header) -> dict:
    config = frappe.conf.get("meet_media_platform") or {}
    if len(body) > MAX_EVENT_BYTES:
        _invalid()
    secret = _webhook_secret(config)
    prefix = next((p for p in HEADER_PREFIXES if header(f"{p}-Signature")), None)
    if not prefix:
        _invalid()
    timestamp = header(f"{prefix}-Timestamp") or ""
    signature = header(f"{prefix}-Signature") or ""
    if (
        not re.fullmatch(r"[0-9]{1,12}", timestamp)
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


def _webhook_secret(config) -> bytes:
    try:
        secret = Path(config.get("webhook_secret_file", "")).read_bytes().strip()
    except OSError:
        secret = b""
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
            # Both outputs of one capture share its folder: same capture, title and start.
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

    def __init__(self, config):
        self.url = media_route.endpoint(config.get("api_url"))
        self.project = config.get("project", "")
        if not self.url or not self.project:
            media_route.unavailable()

    def call(self, operation, payload):
        return media_route.authority_request(
            f"{self.url}/v1/{operation}", media_route.read_credential(self.project), payload
        )

    def download(self, capture, outcome, path: Path) -> int:
        credential = media_route.read_credential(self.project)
        try:
            with requests.post(
                f"{self.url}/v1/recording/artifact",
                json={"capture": capture},
                headers={"Authorization": f"Bearer {credential}"},
                stream=True,
                timeout=(2, 30),
                allow_redirects=False,
            ) as response:
                state = next(
                    (
                        response.headers.get(f"{p}-Recording-State")
                        for p in HEADER_PREFIXES
                        if response.headers.get(f"{p}-Recording-State")
                    ),
                    None,
                )
                expected = int(response.headers.get("Content-Length") or 0)
                if (
                    response.status_code != 200
                    or response.headers.get("Content-Type") != "video/mp4"
                    or state != outcome
                    or not 0 < expected <= MAX_RECORDING_BYTES
                ):
                    media_route.unavailable()
                size = 0
                with path.open("xb") as output:
                    for chunk in response.iter_content(1024 * 1024):
                        size += len(chunk)
                        if size > expected:
                            media_route.unavailable()
                        output.write(chunk)
                if size == expected:
                    return size
        except (requests.RequestException, ValueError):
            pass
        finally:
            credential = None
        media_route.unavailable()
