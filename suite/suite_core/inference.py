"""Shared OpenAI-compatible inference configuration and client for Suite apps.

Follows the same Single DocType + Suite Cloud pull pattern as Mailroom (`Mail Settings`)
and Flock (`Meet Settings`):
- Stored in `Suite Settings` (`inference_base_url`, `inference_api_key`, `inference_model`,
  `inference_connection_source`).
- When connected to Suite Cloud, credentials (`base_url`, `api_key`) are pulled from
  `tenant.get_inference_settings` on `suite_cloud_credentials_validated`, on first missing
  use, and once on HTTP 401 for seamless key/endpoint rotation.
- When self-hosted (no Suite Cloud), an admin enters the URL, key, and model in `Suite Settings`.
- Model selection is always owned by Suite (`Suite Settings.inference_model` or caller default).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, NamedTuple
from urllib.parse import urlparse

import frappe
import requests
from frappe import _
from frappe.utils.password import remove_encrypted_password, set_encrypted_password

from suite.suite_core.utils import (
    get_suite_cloud_config,
    is_suite_cloud_configured,
    muted_messages,
    read_stored_secret,
)

SETTINGS = "Suite Settings"
SECRET_FIELD = "inference_api_key"
MANAGED_FIELDS = ("inference_base_url", SECRET_FIELD, "inference_connection_source")
RETRY_KEY = "suite:inference_fetch_retry"
RETRY_COOLDOWN_SECONDS = 60
SUITE_CLOUD_METHOD = "/api/v2/method/suite_cloud.api.tenant.get_inference_settings"
DEFAULT_MODEL = "openai/gpt-6-luna"
DEFAULT_TIMEOUT_SECONDS = 120


@dataclass(frozen=True)
class InferenceConfig:
    base_url: str
    api_key: str
    model: str
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS
    source: str = "manual"


class ChatResult(NamedTuple):
    data: dict[str, Any]
    usage: dict[str, Any]
    config: InferenceConfig


class TransientInferenceError(Exception):
    """Retryable inference failure (timeout, 408/429, 5xx, transport, Suite Cloud unavailable)."""


class PermanentInferenceError(Exception):
    """Non-retryable inference or configuration failure."""


def _valid_base_url(url: str, *, allow_localhost: bool = False) -> str | None:
    clean = (url or "").strip().rstrip("/")
    if not clean:
        return None
    parsed = urlparse(clean)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        return None
    if parsed.scheme == "http" and not (
        allow_localhost and parsed.hostname in ("127.0.0.1", "localhost", "::1")
    ):
        return None
    return clean


def _suite_cloud_origin() -> tuple[str, str, str, str] | None:
    if not is_suite_cloud_configured():
        return None
    url, tenant, secret = get_suite_cloud_config(
        ("suite_cloud_url", "suite_cloud_tenant", "suite_cloud_secret")
    )
    if not (url and tenant and secret):
        return None
    clean_url = str(url).strip().rstrip("/")
    return clean_url, str(tenant), str(secret), f"{tenant} at {clean_url}"


def _stored_settings() -> tuple[str | None, str | None, str | None, str | None]:
    if not frappe.db:
        return None, None, None, None
    doc = frappe.get_cached_doc(SETTINGS)
    source = (doc.get("inference_connection_source") or "").strip() or None
    base_url = _valid_base_url(doc.get("inference_base_url") or "", allow_localhost=not source)
    api_key = read_stored_secret(doc, SECRET_FIELD)
    model = (doc.get("inference_model") or "").strip() or None
    return base_url, api_key, model, source


def _save_connection(base_url: str | None, api_key: str | None, source: str | None) -> None:
    if api_key:
        set_encrypted_password(SETTINGS, SETTINGS, api_key, fieldname=SECRET_FIELD)
    else:
        remove_encrypted_password(SETTINGS, SETTINGS, fieldname=SECRET_FIELD)
    frappe.db.set_single_value(
        SETTINGS,
        {
            "inference_base_url": base_url or "",
            SECRET_FIELD: "*" * len(api_key) if api_key else None,
            "inference_connection_source": source or "",
        },
        update_modified=False,
    )
    frappe.clear_document_cache(SETTINGS, SETTINGS)


def keep_connection(settings) -> None:
    """Protect Suite Cloud-managed inference fields on Suite Settings save, or unlock self-hosted mode."""
    if is_suite_cloud_configured():
        saved = frappe.db.get_value(SETTINGS, None, MANAGED_FIELDS, as_dict=True) or {}
        settings.update({field: saved.get(field) for field in MANAGED_FIELDS})
        return
    if settings.get("inference_connection_source"):
        settings.inference_connection_source = ""


def validate_settings(settings) -> None:
    """Validate manually entered inference settings when self-hosted."""
    if is_suite_cloud_configured():
        return
    raw_url = (settings.get("inference_base_url") or "").strip()
    if raw_url and not _valid_base_url(raw_url, allow_localhost=True):
        frappe.throw(_("Inference Base URL must be an https:// URL (or http://localhost for local dev)."))


def fetch_from_suite_cloud() -> tuple[str, str, str] | None:
    """Fetch `{base_url, api_key}` from Suite Cloud.

    Returns `None` only when Suite Cloud authoritatively reports no inference configured.
    Raises `TransientInferenceError` on network, HTTP, malformed JSON, or incomplete responses.
    """
    origin = _suite_cloud_origin()
    if not origin:
        return None
    url, tenant, secret, source = origin
    session = requests.Session()
    session.headers.update({"Authorization": f"Tenant {tenant}:{secret}", "Accept": "application/json"})
    try:
        resp = session.get(
            f"{url}{SUITE_CLOUD_METHOD}",
            timeout=(2, 5),
            allow_redirects=False,
        )
    except requests.RequestException as exc:
        raise TransientInferenceError("Suite Cloud inference settings unreachable") from exc
    if not resp.ok:
        raise TransientInferenceError(f"Suite Cloud returned HTTP {resp.status_code}")
    try:
        payload = resp.json() if resp.content else {}
    except ValueError as exc:
        raise TransientInferenceError("Suite Cloud returned non-JSON inference settings") from exc
    if not isinstance(payload, dict):
        raise TransientInferenceError("Suite Cloud returned invalid inference payload")
    data = payload.get("data")
    if data is None:
        return None
    if not isinstance(data, dict):
        raise TransientInferenceError("Suite Cloud returned invalid inference data")
    raw_url = (data.get("base_url") or "").strip()
    api_key = (data.get("api_key") or "").strip()
    if not raw_url and not api_key:
        return None
    base_url = _valid_base_url(raw_url, allow_localhost=False)
    if not (base_url and api_key):
        raise TransientInferenceError("Suite Cloud returned incomplete inference settings")
    return base_url, api_key, source


def refresh() -> tuple[str, str, str] | None:
    """Ask Suite Cloud for inference settings and persist them to `Suite Settings`.

    Raises `TransientInferenceError` on outage without clearing previously saved credentials.
    """
    fetched = fetch_from_suite_cloud()
    if fetched:
        _save_connection(*fetched)
        frappe.cache.delete_value(RETRY_KEY)
        return fetched
    _save_connection(None, None, None)
    frappe.cache.set_value(RETRY_KEY, 1, expires_in_sec=RETRY_COOLDOWN_SECONDS)
    return None


def refresh_job() -> None:
    if not is_suite_cloud_configured():
        return
    try:
        refresh()
    except Exception:
        frappe.db.rollback()
        frappe.logger("suite_inference").warning("Could not refresh inference settings from Suite Cloud")


def on_credentials_validated() -> str:
    """`suite_cloud_credentials_validated` hook: refresh inference credentials into `Suite Settings`."""
    messages = list(frappe.local.message_log)
    try:
        with muted_messages():
            fetched = refresh()
    except Exception:
        frappe.local.message_log = messages
        return _("Inference could not read its connection now.")
    if fetched:
        return _("Inference uses {0}.").format(frappe.bold(fetched[0]))
    return _("This tenant has no inference configured yet.")


def get_config(
    *,
    default_model: str = DEFAULT_MODEL,
    allow_fetch: bool = True,
    raise_on_unavailable: bool = False,
) -> InferenceConfig | None:
    """Return validated inference config from `Suite Settings` (auto-pulling from Suite Cloud if needed)."""
    base_url, api_key, stored_model, stored_source = _stored_settings()
    model = stored_model or default_model or DEFAULT_MODEL
    origin = _suite_cloud_origin()

    if origin:
        expected_source = origin[3]
        if base_url and api_key and stored_source == expected_source:
            return InferenceConfig(base_url=base_url, api_key=api_key, model=model, source="suite_cloud")
        if not allow_fetch:
            return None
        if frappe.cache.get_value(RETRY_KEY):
            if raise_on_unavailable:
                raise TransientInferenceError("Inference settings refresh cooling down")
            return None
        try:
            fetched = fetch_from_suite_cloud()
        except TransientInferenceError:
            frappe.cache.set_value(RETRY_KEY, 1, expires_in_sec=RETRY_COOLDOWN_SECONDS)
            if raise_on_unavailable:
                raise
            return None
        if not fetched:
            frappe.cache.set_value(RETRY_KEY, 1, expires_in_sec=RETRY_COOLDOWN_SECONDS)
            return None
        frappe.cache.delete_value(RETRY_KEY)
        frappe.enqueue(
            "suite.suite_core.inference.refresh_job",
            enqueue_after_commit=True,
            job_id="suite-inference-refresh",
            deduplicate=True,
        )
        return InferenceConfig(base_url=fetched[0], api_key=fetched[1], model=model, source="suite_cloud")

    if is_suite_cloud_configured():
        return None
    if base_url and api_key and not stored_source:
        return InferenceConfig(base_url=base_url, api_key=api_key, model=model, source="manual")
    return None


def is_configured(*, allow_fetch: bool = True) -> bool:
    return get_config(allow_fetch=allow_fetch) is not None


def _post_completion(cfg: InferenceConfig, payload: dict[str, Any]) -> requests.Response:
    try:
        return requests.post(
            f"{cfg.base_url}/chat/completions",
            json=payload,
            headers={"Authorization": f"Bearer {cfg.api_key}"},
            timeout=(5, cfg.timeout_seconds),
            allow_redirects=False,
        )
    except requests.RequestException as exc:
        raise TransientInferenceError("Inference request failed") from exc


def chat_json_result(
    cfg: InferenceConfig,
    *,
    system: str,
    user_content: str,
    json_schema: dict[str, Any],
    temperature: float = 0.1,
    max_tokens: int | None = None,
) -> ChatResult:
    """Call OpenAI-compatible `/chat/completions` with strict `json_schema` output."""
    payload: dict[str, Any] = {
        "model": cfg.model,
        "temperature": temperature,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user_content}],
        "response_format": {"type": "json_schema", "json_schema": json_schema},
    }
    if max_tokens is not None:
        payload["max_tokens"] = max_tokens

    active_cfg = cfg
    response = _post_completion(active_cfg, payload)
    if response.status_code == 401 and active_cfg.source == "suite_cloud":
        fetched = fetch_from_suite_cloud()
        if fetched and (fetched[0] != active_cfg.base_url or fetched[1] != active_cfg.api_key):
            frappe.enqueue(
                "suite.suite_core.inference.refresh_job",
                enqueue_after_commit=True,
                job_id="suite-inference-refresh",
                deduplicate=True,
            )
            active_cfg = InferenceConfig(
                base_url=fetched[0],
                api_key=fetched[1],
                model=active_cfg.model,
                timeout_seconds=active_cfg.timeout_seconds,
                source="suite_cloud",
            )
            response = _post_completion(active_cfg, payload)

    if response.status_code in (408, 429) or response.status_code >= 500:
        raise TransientInferenceError(f"Inference temporary HTTP {response.status_code}")
    if response.status_code != 200:
        raise PermanentInferenceError(f"Inference refused with HTTP {response.status_code}")
    try:
        body = response.json()
        content = body["choices"][0]["message"]["content"]
        parsed = json.loads(content) if isinstance(content, str) else content
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise PermanentInferenceError("Inference returned malformed JSON") from exc
    if not isinstance(parsed, dict):
        raise PermanentInferenceError("Inference returned non-object JSON")
    usage = body.get("usage") if isinstance(body.get("usage"), dict) else {}
    return ChatResult(parsed, usage, active_cfg)


def _post_audio_transcription(
    cfg: InferenceConfig,
    *,
    model: str,
    audio: bytes,
    filename: str,
    content_type: str,
) -> requests.Response:
    try:
        return requests.post(
            f"{cfg.base_url}/audio/transcriptions",
            data={"model": model},
            files={"file": (filename, audio, content_type)},
            headers={"Authorization": f"Bearer {cfg.api_key}"},
            timeout=(5, cfg.timeout_seconds),
            allow_redirects=False,
        )
    except requests.RequestException as exc:
        raise TransientInferenceError("Audio transcription request failed") from exc


def transcribe_audio(
    cfg: InferenceConfig,
    *,
    audio: bytes,
    filename: str = "segment.wav",
    content_type: str = "audio/wav",
    model: str | None = None,
) -> str:
    """Call OpenAI-compatible `/audio/transcriptions` and return the transcribed text."""
    chosen_model = (model or cfg.model).strip()
    active_cfg = cfg
    response = _post_audio_transcription(
        active_cfg,
        model=chosen_model,
        audio=audio,
        filename=filename,
        content_type=content_type,
    )
    if response.status_code == 401 and active_cfg.source == "suite_cloud":
        fetched = fetch_from_suite_cloud()
        if fetched and (fetched[0] != active_cfg.base_url or fetched[1] != active_cfg.api_key):
            frappe.enqueue(
                "suite.suite_core.inference.refresh_job",
                enqueue_after_commit=True,
                job_id="suite-inference-refresh",
                deduplicate=True,
            )
            active_cfg = InferenceConfig(
                base_url=fetched[0],
                api_key=fetched[1],
                model=active_cfg.model,
                timeout_seconds=active_cfg.timeout_seconds,
                source="suite_cloud",
            )
            response = _post_audio_transcription(
                active_cfg,
                model=chosen_model,
                audio=audio,
                filename=filename,
                content_type=content_type,
            )

    if response.status_code in (408, 429) or response.status_code >= 500:
        raise TransientInferenceError(f"Audio transcription temporary HTTP {response.status_code}")
    if response.status_code != 200:
        raise PermanentInferenceError(f"Audio transcription refused with HTTP {response.status_code}")
    try:
        body = response.json()
        text = body["text"]
    except (ValueError, KeyError, TypeError) as exc:
        raise PermanentInferenceError("Audio transcription returned malformed JSON") from exc
    if not isinstance(text, str):
        raise PermanentInferenceError("Audio transcription returned non-string text")
    return text.strip()


def chat_json(
    cfg: InferenceConfig,
    *,
    system: str,
    user_content: str,
    json_schema: dict[str, Any],
    temperature: float = 0.1,
    max_tokens: int | None = None,
) -> dict[str, Any]:
    """Call OpenAI-compatible `/chat/completions` and return parsed JSON object."""
    return chat_json_result(
        cfg,
        system=system,
        user_content=user_content,
        json_schema=json_schema,
        temperature=temperature,
        max_tokens=max_tokens,
    ).data
