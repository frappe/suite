"""Shared OpenAI-compatible inference configuration and client for Suite apps.

Site configuration lives under `suite_inference` in `site_config.json`, typically
provisioned via `frappe/grove` or an operator-managed endpoint:

    "suite_inference": {
        "base_url": "https://inference.staging.frappe.cloud/openai/v1",
        "api_key": "...",
        "model": "openai/gpt-6-luna",
        "models": {"meet_summary": "openai/gpt-6-luna"},
        "max_context_tokens": 32000,
        "timeout_seconds": 120
    }

Any Suite product may call `is_configured()`, `get_config()`, and `chat_json()`
without duplicating endpoint validation, auth headers, or HTTP error handling.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import frappe
import requests

CONFIG_KEY = "suite_inference"
DEFAULT_MAX_CONTEXT_TOKENS = 32_000
DEFAULT_TIMEOUT_SECONDS = 120


@dataclass(frozen=True)
class InferenceConfig:
    base_url: str
    api_key: str
    model: str
    max_context_tokens: int = DEFAULT_MAX_CONTEXT_TOKENS
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS


class TransientInferenceError(Exception):
    """Retryable inference failure (timeout, 408/429, 5xx, transport)."""


class PermanentInferenceError(Exception):
    """Non-retryable inference or configuration failure."""


def _parse_config(raw: Any, *, task: str | None = None) -> InferenceConfig | None:
    if not isinstance(raw, dict):
        return None
    base_url = (raw.get("base_url") or "").strip()
    api_key = (raw.get("api_key") or "").strip()
    models = raw.get("models")
    task_model = (models.get(task) or "").strip() if task and isinstance(models, dict) else ""
    model = task_model or (raw.get("model") or "").strip()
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
    )


def get_config(*, task: str | None = None, fallback_key: str | None = None) -> InferenceConfig | None:
    """Return validated shared inference config, optionally resolving a per-task model override."""
    cfg = _parse_config(frappe.conf.get(CONFIG_KEY), task=task)
    if cfg is not None or not fallback_key:
        return cfg
    return _parse_config(frappe.conf.get(fallback_key), task=task)


def is_configured(*, task: str | None = None, fallback_key: str | None = None) -> bool:
    """Whether shared inference is configured for `task`."""
    return get_config(task=task, fallback_key=fallback_key) is not None


def chat_json(
    cfg: InferenceConfig,
    *,
    system: str,
    user_content: str,
    json_schema: dict[str, Any],
    temperature: float = 0.1,
) -> dict[str, Any]:
    """Call an OpenAI-compatible `/chat/completions` endpoint with strict `json_schema` output."""
    url = f"{cfg.base_url}/chat/completions"
    payload = {
        "model": cfg.model,
        "temperature": temperature,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user_content},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": json_schema,
        },
    }
    try:
        response = requests.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {cfg.api_key}"},
            timeout=(5, cfg.timeout_seconds),
            allow_redirects=False,
        )
    except requests.RequestException as exc:
        raise TransientInferenceError("Inference request failed") from exc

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
    return parsed
