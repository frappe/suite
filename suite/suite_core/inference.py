"""Shared OpenAI-compatible inference configuration and client for Suite apps.

Resolves config from `suite_inference` in `site_config.json` (self-hosted override)
or from Suite Cloud (`tenant.get_inference_settings`) when connected, caching the
tenant config in Redis and refreshing once on HTTP 401 for seamless key rotation.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import frappe
import requests
from frappe import _

from suite.suite_core.utils import get_suite_cloud_config, is_suite_cloud_configured

CONFIG_KEY = "suite_inference"
CACHE_KEY = "suite:inference_config"
RETRY_KEY = "suite:inference_fetch_retry"
CACHE_TTL_SECONDS = 3600
RETRY_COOLDOWN_SECONDS = 60
SUITE_CLOUD_METHOD = "/api/v2/method/suite_cloud.api.tenant.get_inference_settings"
DEFAULT_MODEL = "openai/gpt-6-luna"
DEFAULT_MAX_CONTEXT_TOKENS = 32_000
DEFAULT_TIMEOUT_SECONDS = 120


@dataclass(frozen=True)
class InferenceConfig:
    base_url: str
    api_key: str
    model: str
    max_context_tokens: int = DEFAULT_MAX_CONTEXT_TOKENS
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS
    source: str = "site_config"


class TransientInferenceError(Exception):
    """Retryable inference failure (timeout, 408/429, 5xx, transport)."""


class PermanentInferenceError(Exception):
    """Non-retryable inference or configuration failure."""


def _resolve_model(
    raw: dict[str, Any], *, task: str | None = None, default_model: str = DEFAULT_MODEL
) -> str:
    local = frappe.conf.get(CONFIG_KEY)
    sources = (local, raw) if isinstance(local, dict) else (raw,)
    if task:
        for src in sources:
            models = src.get("models")
            if isinstance(models, dict) and (m := (models.get(task) or "").strip()):
                return m
    for src in sources:
        if m := (src.get("model") or "").strip():
            return m
    return default_model


def _parse_config(
    raw: Any,
    *,
    task: str | None = None,
    source: str = "site_config",
    default_model: str = DEFAULT_MODEL,
) -> InferenceConfig | None:
    if not isinstance(raw, dict):
        return None
    base_url = (raw.get("base_url") or "").strip()
    api_key = (raw.get("api_key") or "").strip()
    model = _resolve_model(raw, task=task, default_model=default_model)
    if not (base_url and api_key and model):
        return None
    parsed = urlparse(base_url)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        return None
    if parsed.scheme == "http" and parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
        return None
    return InferenceConfig(
        base_url=base_url.rstrip("/"),
        api_key=api_key,
        model=model,
        max_context_tokens=int(raw.get("max_context_tokens") or DEFAULT_MAX_CONTEXT_TOKENS),
        timeout_seconds=int(raw.get("timeout_seconds") or DEFAULT_TIMEOUT_SECONDS),
        source=source,
    )


def _suite_cloud_origin() -> tuple[str, str, str, str] | None:
    if not is_suite_cloud_configured():
        return None
    url, tenant, secret = get_suite_cloud_config(
        ("suite_cloud_url", "suite_cloud_tenant", "suite_cloud_secret")
    )
    if not (url and tenant and secret):
        return None
    clean_url = str(url).strip().rstrip("/")
    return clean_url, str(tenant), str(secret), f"{tenant}@{clean_url}"


def fetch_from_suite_cloud() -> dict[str, Any] | None:
    """Fetch tenant inference settings from Suite Cloud and cache them."""
    origin = _suite_cloud_origin()
    if not origin:
        return None
    url, tenant, secret, tag = origin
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
    raw = data if isinstance(data, dict) else None
    frappe.cache.set_value(CACHE_KEY, {"origin": tag, "config": raw}, expires_in_sec=CACHE_TTL_SECONDS)
    frappe.cache.delete_value(RETRY_KEY)
    return raw


def _suite_cloud_raw(*, force_refresh: bool = False) -> dict[str, Any] | None:
    origin = _suite_cloud_origin()
    if not origin:
        return None
    tag = origin[3]
    if not force_refresh:
        cached = frappe.cache.get_value(CACHE_KEY)
        if isinstance(cached, dict) and cached.get("origin") == tag:
            return cached.get("config")
        if frappe.cache.get_value(RETRY_KEY):
            return None
    return fetch_from_suite_cloud()


def on_credentials_validated() -> str:
    """Refresh Suite Cloud inference config when credentials are validated."""
    try:
        raw = fetch_from_suite_cloud()
    except Exception:
        return _("Inference settings could not be refreshed now.")
    cfg = _parse_config(raw, source="suite_cloud")
    if cfg:
        return _("Suite inference uses {0}.").format(frappe.bold(cfg.base_url))
    return _("Suite inference is not configured for this tenant.")


def get_config(
    *,
    task: str | None = None,
    fallback_key: str | None = None,
    default_model: str = DEFAULT_MODEL,
) -> InferenceConfig | None:
    """Return validated inference config from site_config or Suite Cloud (model owned by Suite)."""
    for key in (CONFIG_KEY, fallback_key):
        if key:
            cfg = _parse_config(
                frappe.conf.get(key), task=task, source="site_config", default_model=default_model
            )
            if cfg is not None:
                return cfg
    return _parse_config(_suite_cloud_raw(), task=task, source="suite_cloud", default_model=default_model)


def is_configured(*, task: str | None = None, fallback_key: str | None = None) -> bool:
    return get_config(task=task, fallback_key=fallback_key) is not None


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
    payload = {
        "model": cfg.model,
        "temperature": temperature,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user_content}],
        "response_format": {"type": "json_schema", "json_schema": json_schema},
    }
    response = _post_completion(cfg, payload)
    if response.status_code == 401 and cfg.source == "suite_cloud":
        refreshed = _parse_config(_suite_cloud_raw(force_refresh=True), task=task, source="suite_cloud")
        if refreshed and refreshed.api_key != cfg.api_key:
            payload["model"] = refreshed.model
            response = _post_completion(refreshed, payload)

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
