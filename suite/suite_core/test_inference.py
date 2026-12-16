"""Standalone tests for shared Suite Settings inference config, Suite Cloud pull, and 401 rotation."""

from __future__ import annotations

import json
import unittest
from unittest import mock

from suite.suite_core import inference


class TestSuiteInference(unittest.TestCase):
    def test_self_hosted_reads_suite_settings(self):
        with (
            mock.patch.object(
                inference,
                "_stored_settings",
                return_value=(
                    "https://inference.staging.frappe.cloud/openai/v1",
                    "manual-key",
                    "openai/gpt-6-sol",
                    None,
                ),
            ),
            mock.patch.object(inference, "_suite_cloud_origin", return_value=None),
        ):
            cfg = inference.get_config(task="meet_summary")
        assert cfg is not None
        self.assertEqual((cfg.source, cfg.api_key, cfg.model), ("manual", "manual-key", "openai/gpt-6-sol"))

    def test_rejects_stale_tenant_source_and_pulls_from_suite_cloud_with_401_rotation(self):
        fake_cache = mock.Mock(get_value=mock.Mock(return_value=None))

        def sc_resp(key: str):
            return mock.Mock(
                ok=True,
                content=b"1",
                json=lambda: {
                    "data": {
                        "base_url": "https://inference.staging.frappe.cloud/openai/v1/",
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
                inference,
                "_stored_settings",
                return_value=(
                    "https://old.example/v1",
                    "stale-key",
                    "openai/gpt-6-luna",
                    "other at https://cloud.test",
                ),
            ),
            mock.patch.object(
                inference,
                "_suite_cloud_origin",
                return_value=("https://cloud.test", "t1", "sec", "t1 at https://cloud.test"),
            ),
            mock.patch.object(inference.frappe, "cache", fake_cache),
            mock.patch.object(inference.frappe, "enqueue") as enqueue,
            mock.patch.object(
                inference.requests, "get", side_effect=[sc_resp("old-key"), sc_resp("new-key")]
            ),
            mock.patch.object(
                inference.requests, "post", side_effect=[mock.Mock(status_code=401), ok_llm]
            ) as post,
        ):
            cfg = inference.get_config(task="meet_summary")
            assert cfg is not None
            self.assertEqual(
                (cfg.source, cfg.api_key, cfg.model), ("suite_cloud", "old-key", "openai/gpt-6-luna")
            )
            out = inference.chat_json(cfg, system="s", user_content="u", json_schema={"name": "x"})
            self.assertEqual(out, {"ok": True})
            self.assertEqual(post.call_count, 2)
            self.assertEqual(post.call_args.kwargs["headers"]["Authorization"], "Bearer new-key")
            self.assertEqual(enqueue.call_count, 2)


if __name__ == "__main__":
    unittest.main()
