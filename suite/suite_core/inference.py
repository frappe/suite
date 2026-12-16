"""Shared OpenAI-compatible inference configuration and client for Suite apps.

Follows the same Single DocType + Suite Cloud pull pattern as Mailroom (`Mail Settings`)
and Flock (`Meet Settings`):
- Stored in `Suite Settings` (`inference_base_url`, `inference_api_key`, `inference_model`,
  `inference_connection_source`).
- When connected to Suite Cloud, credentials (`base_url`, `api_key`) are pulled from
  `tenant.get_inference_settings` on `suite_cloud_credentials_validated`, on first missing
  use, and once on HTTP 401 for seamless key rotation.
- When self-hosted (no Suite Cloud), an admin enters the URL, key, and model in `Suite Settings`.
- Model selection is always owned by Suite (`Suite Settings.inference_model` or caller default).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any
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


class TransientInferenceError(Exception):
    """Retryable inference failure (timeout, 408/429, 5xx, transport)."""


class PermanentInferenceError(Exception):
    """Non-retryable inference or configuration failure."""


def _valid_base_url(url: str) -> str | None:
    clean = (url or "").strip().rstrip("/")
    if not clean:
        return None
    parsed = urlparse(clean)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        return None
    if parsed.scheme == "http" and parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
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


def _stored_settings() -> tuple[str | None, str | None, str, str | None]:
    if not frappe.db:
        return None, None, DEFAULT_MODEL, None
    doc = frappe.get_cached_doc(SETTINGS)
    base_url = _valid_base_url(doc.get("inference_base_url") or "")
    api_key = read_stored_secret(doc, SECRET_FIELD)
    model = (doc.get("inference_model") or "").strip() or DEFAULT_MODEL
    source = (doc.get("inference_connection_source") or "").strip() or None
    return base_url, api_key, model, source


def _save_connection(base_url: str | None, api_key: str | None, source: str | None) -> None:
    frappe.db.set_single_value(
        SETTINGS,
        {
            "inference_base_url": base_url or "",
            "inference_connection_source": source or "",
        },
        update_modified=False,
    )
    if api_key:
        set_encrypted_password(SETTINGS, SETTINGS, api_key, fieldname=SECRET_FIELD)
    else:
        remove_encrypted_password(SETTINGS, SETTINGS, fieldname=SECRET_FIELD)
    frappe.clear_document_cache(SETTINGS, SETTINGS)


def fetch_from_suite_cloud() -> tuple[str, str, str] | None:
    """Fetch `{base_url, api_key}` from Suite Cloud, or None when not configured / unreachable."""
    origin = _suite_cloud_origin()
    if not origin:
        return None
    url, tenant, secret, source = origin
    try:
        resp = requests.get(
            f"{url}{SUITE_CLOUD_METHOD}",
            headers={"Authorization": f"Tenant {tenant}:{secret}", "Accept": "application/json"},
            timeout=(2, 5),
            allow_redirects=False,
        )
    except requests.RequestException:
        frappe.cache.set_value(RETRY_KEY, 1, expires_in_sec=RETRY_COOLDOWN_SECONDS)
        return None
    if not resp.ok:
        frappe.cache.set_value(RETRY_KEY, 1, expires_in_sec=RETRY_COOLDOWN_SECONDS)
        return None
    payload = resp.json() if resp.content else {}
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return None
    base_url = _valid_base_url(data.get("base_url") or "")
    api_key = (data.get("api_key") or "").strip()
    if not (base_url and api_key):
        return None
    frappe.cache.delete_value(RETRY_KEY)
    return base_url, api_key, source


def refresh() -> tuple[str, str, str] | None:
    """Ask Suite Cloud for inference settings and persist them to `Suite Settings`."""
    fetched = fetch_from_suite_cloud()
    if fetched:
        _save_connection(*fetched)
        return fetched
    _save_connection(None, None, None)
    return None


def refresh_job() -> None:
    if is_suite_cloud_configured():
        refresh()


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
    task: str | None = None,
    default_model: str = DEFAULT_MODEL,
) -> InferenceConfig | None:
    """Return validated inference config from `Suite Settings` (auto-pulling from Suite Cloud if needed)."""
    del task
    base_url, api_key, stored_model, stored_source = _stored_settings()
    model = stored_model or default_model
    origin = _suite_cloud_origin()

    if origin:
        expected_source = origin[3]
        if base_url and api_key and stored_source == expected_source:
            return InferenceConfig(base_url=base_url, api_key=api_key, model=model, source="suite_cloud")
        if frappe.cache.get_value(RETRY_KEY):
            return None
        fetched = fetch_from_suite_cloud()
        if not fetched:
            return None
        frappe.enqueue(
            "suite.suite_core.inference.refresh_job",
            enqueue_after_commit=True,
            job_id="suite-inference-refresh",
            deduplicate=True,
        )
        return InferenceConfig(base_url=fetched[0], api_key=fetched[1], model=model, source="suite_cloud")

    if base_url and api_key and not stored_source:
        return InferenceConfig(base_url=base_url, api_key=api_key, model=model, source="manual")
    return None


def is_configured(*, task: str | None = None) -> bool:
    return get_config(task=task) is not None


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


def chat_json(
    cfg: InferenceConfig,
    *,
    system: str,
    user_content: str,
    json_schema: dict[str, Any],
    temperature: float = 0.1,
    task: str | None = None,
) -> dict[str, Any]:
    """Call OpenAI-compatible `/chat/completions` with strict `json_schema` output."""
    del task
    payload = {
        "model": cfg.model,
        "temperature": temperature,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user_content}],
        "response_format": {"type": "json_schema", "json_schema": json_schema},
    }
    response = _post_completion(cfg, payload)
    if response.status_code == 401 and cfg.source == "suite_cloud":
        fetched = fetch_from_suite_cloud()
        if fetched and fetched[1] != cfg.api_key:
            frappe.enqueue(
                "suite.suite_core.inference.refresh_job",
                enqueue_after_commit=True,
                job_id="suite-inference-refresh",
                deduplicate=True,
            )
            rotated = InferenceConfig(
                base_url=fetched[0], api_key=fetched[1], model=cfg.model, source="suite_cloud"
            )
            response = _post_completion(rotated, payload)

    if response.status_code in (408, 429) or response.status_code >= 500:
        raise TransientInferenceError(f"Inference temporary HTTP {response.status_code}")
    if response.status_code != 200:
        raise PermanentInferenceError(f"Inference refused with HTTP {response.status_code}")
    try:
        content = response.json()["choices"][0]["message"]["content"]
        parsed = json.loads(content) if isinstance(content, str) else content
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise PermanentInferenceError("Inference returned malformed JSON") from exc
    if not isinstance(parsed, dict):
        raise PermanentInferenceError("Inference returned non-object JSON")
    return parsed
