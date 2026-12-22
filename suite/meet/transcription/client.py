"""Short-lived, site/capture scoped control and source capabilities."""

import hashlib
import io
import time
import wave
from urllib.parse import quote, urlsplit

import frappe
import jwt
import requests

from suite.meet.transcription.protocol import DEFAULT_TRANSCRIPTION_MODEL
from suite.suite_core import inference


class TranscriptionError(Exception):
    def __init__(self, code: str, *, transient: bool = True):
        super().__init__(code)
        self.code = code
        self.transient = transient


def origin():
    return (frappe.conf.get("recorder_site_origin") or frappe.utils.get_url()).rstrip("/")


def _url(setting):
    value = (frappe.conf.get(setting) or "").rstrip("/")
    parsed = urlsplit(value)
    if (
        parsed.scheme not in ("https", "http")
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or parsed.path not in ("", "/")
    ):
        raise ValueError("Invalid transcription service origin")
    if (
        parsed.scheme == "http"
        and parsed.hostname not in ("localhost", "127.0.0.1", "::1")
        and not frappe.conf.get("developer_mode")
    ):
        raise ValueError("Transcription services require HTTPS")
    return value


def source_token(capture, room, operation, **limits):
    now = int(time.time())
    return jwt.encode(
        {
            "iss": origin(),
            "aud": "meet-transcription-source",
            "site": frappe.local.site,
            "origin": origin(),
            "room": room,
            "capture": capture,
            "operation": operation,
            "iat": now,
            "exp": now + (14460 if operation == "capture" else 120),
            **limits,
        },
        frappe.conf.get("recorder_secret"),
        algorithm="HS256",
        headers={"typ": "meet-transcription-source+jwt"},
    )


def recorder(capture, room, operation, *, body=None):
    method, suffix = {
        "reserve": ("POST", ""),
        "manifest": ("GET", "/manifest"),
        "delete": ("DELETE", ""),
        "complete": ("POST", "/complete"),
    }[operation]
    token = source_token(
        capture,
        room,
        "capture" if operation == "complete" else operation,
        **(body or {}) if operation == "reserve" else {},
    )
    response = requests.request(
        method,
        _url("recorder_server_url") + "/v1/transcriptions/" + quote(capture, safe="") + suffix,
        json=body,
        headers={"Authorization": "Bearer " + token},
        timeout=(2, 10),
        allow_redirects=False,
    )
    if operation == "delete" and response.status_code == 404:
        return {"deleted": True}
    if 300 <= response.status_code < 400:
        raise ValueError("Transcription service redirects are not supported")
    response.raise_for_status()
    if len(response.content) > 32 * 1024 * 1024:
        raise ValueError("Transcription manifest exceeds bounds")
    return response.json()


def sfu(capture, room, operation):
    now = int(time.time())
    token = jwt.encode(
        {
            "iss": origin(),
            "aud": "meet-transcription-control",
            "origin": origin(),
            "site": frappe.local.site,
            "room": room,
            "capture": capture,
            "operation": operation,
            "iat": now,
            "exp": now + 120,
            "jti": frappe.generate_hash(length=32),
        },
        frappe.conf.get("sfu_secret"),
        algorithm="HS256",
        headers={"typ": "meet-transcription-command+jwt"},
    )
    body = (
        {
            "recorder_origin": _url("recorder_server_url"),
            "source_token": source_token(capture, room, "capture"),
            "max_duration_ms": 14400000,
        }
        if operation == "start"
        else {}
    )
    response = requests.request(
        "GET" if operation == "query" else "POST",
        _url("sfu_server_url")
        + "/v1/transcriptions/"
        + quote(capture, safe="")
        + ("" if operation == "query" else "/" + operation),
        json=body,
        headers={"Authorization": "Bearer " + token},
        timeout=(2, 10),
        allow_redirects=False,
    )
    if 300 <= response.status_code < 400:
        raise ValueError("Transcription service redirects are not supported")
    response.raise_for_status()
    return response.json()


def authorize_manifest(job):
    manifest = frappe.parse_json(job.manifest)
    base = _url("recorder_server_url") + "/v1/transcriptions/" + quote(job.capture, safe="")
    return {
        **manifest,
        "segments": [
            {
                **s,
                "encoding": "pcm_s16le",
                "url": base + "/segments/" + quote(s["source_id"], safe=""),
                "authorization": "Bearer "
                + source_token(job.capture, job.meet_room, "source", source_id=s["source_id"]),
            }
            for s in manifest["segments"]
        ],
    }


def download_source(segment: dict) -> bytes:
    expected_size = segment["size"]
    try:
        with requests.get(
            segment["url"],
            headers={"Authorization": segment["authorization"]},
            timeout=(5, 30),
            allow_redirects=False,
            stream=True,
        ) as response:
            if 300 <= response.status_code < 400:
                raise TranscriptionError("source_redirect_refused", transient=False)
            if response.status_code == 404:
                raise TranscriptionError("source_missing", transient=False)
            if response.status_code >= 500 or response.status_code == 429:
                raise TranscriptionError("source_download_failed", transient=True)
            if not response.ok:
                raise TranscriptionError("source_download_rejected", transient=False)
            buf = bytearray()
            for chunk in response.iter_content(chunk_size=65536):
                if not chunk:
                    continue
                if len(buf) + len(chunk) > expected_size:
                    raise TranscriptionError("source_integrity_mismatch", transient=False)
                buf.extend(chunk)
    except requests.RequestException as err:
        raise TranscriptionError("source_download_failed", transient=True) from err
    pcm = bytes(buf)
    if len(pcm) != expected_size or hashlib.sha256(pcm).hexdigest() != segment["sha256"]:
        raise TranscriptionError("source_integrity_mismatch", transient=False)
    return pcm


def pcm_to_wav(pcm: bytes, sample_rate: int = 24000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(pcm)
    return buf.getvalue()


def transcribe_pcm(pcm: bytes, *, sample_rate: int = 24000, model: str | None = None) -> str:
    if not any(pcm):
        return ""
    chosen_model = (model or frappe.conf.get("transcription_model") or DEFAULT_TRANSCRIPTION_MODEL).strip()
    try:
        cfg = inference.get_config(default_model=chosen_model, raise_on_unavailable=True)
    except inference.TransientInferenceError as err:
        raise TranscriptionError("transcription_api_unavailable", transient=True) from err
    if not cfg:
        raise TranscriptionError("transcription_not_configured", transient=False)
    wav_bytes = pcm_to_wav(pcm, sample_rate=sample_rate)
    try:
        return inference.transcribe_audio(cfg, audio=wav_bytes, model=chosen_model)
    except inference.TransientInferenceError as err:
        raise TranscriptionError("transcription_api_unavailable", transient=True) from err
    except inference.PermanentInferenceError as err:
        raise TranscriptionError("transcription_api_rejected", transient=False) from err
