"""Standalone tests for shared Suite inference config, Suite Cloud pull, and 401 rotation."""

from __future__ import annotations

import json
import unittest
from unittest import mock

from suite.suite_core import inference


class TestSuiteInference(unittest.TestCase):
    def test_site_config_and_per_task_override(self):
        conf = {
            "suite_inference": {
                "base_url": "https://inference.staging.frappe.cloud/openai/v1/",
                "api_key": "k",
                "model": "openai/gpt-6-luna",
                "models": {"meet_summary": "openai/gpt-6-sol"},
                "max_context_tokens": 64000,
            }
        }
        with mock.patch.object(inference.frappe, "conf", conf):
            self.assertEqual(inference.get_config().model, "openai/gpt-6-luna")
            meet = inference.get_config(task="meet_summary")
            self.assertEqual((meet.model, meet.max_context_tokens), ("openai/gpt-6-sol", 64000))

    def test_rejects_non_loopback_http_and_supports_legacy_fallback(self):
        with mock.patch.object(
            inference.frappe,
            "conf",
            {"suite_inference": {"base_url": "http://example.com/v1", "api_key": "k", "model": "m"}},
        ):
            self.assertIsNone(inference.get_config())
        with mock.patch.object(
            inference.frappe,
            "conf",
            {"meet_summary": {"base_url": "http://127.0.0.1:8080/v1", "api_key": "k", "model": "m"}},
        ):
            self.assertEqual(
                inference.get_config(task="meet_summary", fallback_key="meet_summary").model, "m"
            )

    def test_pulls_from_suite_cloud_and_rotates_on_401(self):
        cache_store: dict[str, object] = {}
        fake_cache = mock.Mock(
            get_value=lambda k: cache_store.get(k),
            set_value=lambda k, v, **_: cache_store.__setitem__(k, v),
            delete_value=lambda k: cache_store.pop(k, None),
        )

        def sc_resp(key: str):
            return mock.Mock(
                ok=True,
                content=b"1",
                json=lambda: {
                    "data": {
                        "base_url": "https://inference.staging.frappe.cloud/openai/v1",
                        "api_key": key,
                    }
                },
            )

        ok_llm = mock.Mock(
            status_code=200,
            json=lambda: {"choices": [{"message": {"content": json.dumps({"ok": True})}}]},
        )
        with (
            mock.patch.object(
                inference.frappe,
                "conf",
                {"suite_inference": {"models": {"meet_summary": "openai/gpt-6-sol"}}},
            ),
            mock.patch.object(inference.frappe, "cache", fake_cache),
            mock.patch.object(inference, "is_suite_cloud_configured", return_value=True),
            mock.patch.object(
                inference,
                "get_suite_cloud_config",
                return_value=("https://cloud.frappe.test", "t1", "sec"),
            ),
            mock.patch.object(
                inference.requests, "get", side_effect=[sc_resp("old-key"), sc_resp("new-key")]
            ),
            mock.patch.object(
                inference.requests, "post", side_effect=[mock.Mock(status_code=401), ok_llm]
            ) as post,
        ):
            cfg = inference.get_config(task="meet_summary")
            self.assertEqual(
                (cfg.source, cfg.api_key, cfg.model), ("suite_cloud", "old-key", "openai/gpt-6-sol")
            )
            out = inference.chat_json(
                cfg, system="s", user_content="u", json_schema={"name": "x"}, task="meet_summary"
            )
            self.assertEqual(out, {"ok": True})
            self.assertEqual(post.call_count, 2)
            self.assertEqual(post.call_args.kwargs["headers"]["Authorization"], "Bearer new-key")


if __name__ == "__main__":
    unittest.main()
