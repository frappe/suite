"""Standalone tests for shared Suite inference configuration and client."""

from __future__ import annotations

import unittest
from unittest import mock

from suite.suite_core import inference


class TestSuiteInferenceConfig(unittest.TestCase):
    def test_resolves_shared_config_and_per_task_model_override(self):
        conf = {
            "suite_inference": {
                "base_url": "https://inference.staging.frappe.cloud/openai/v1/",
                "api_key": "secret-key",
                "model": "openai/gpt-6-luna",
                "models": {"meet_summary": "openai/gpt-6-sol"},
                "max_context_tokens": 64000,
            }
        }
        with mock.patch.object(inference.frappe, "conf", conf):
            default_cfg = inference.get_config()
            meet_cfg = inference.get_config(task="meet_summary")
            other_cfg = inference.get_config(task="writer_assist")

        assert default_cfg is not None
        assert meet_cfg is not None
        assert other_cfg is not None
        self.assertEqual(default_cfg.base_url, "https://inference.staging.frappe.cloud/openai/v1")
        self.assertEqual(default_cfg.model, "openai/gpt-6-luna")
        self.assertEqual(meet_cfg.model, "openai/gpt-6-sol")
        self.assertEqual(other_cfg.model, "openai/gpt-6-luna")
        self.assertEqual(meet_cfg.max_context_tokens, 64000)

    def test_rejects_non_loopback_http(self):
        conf = {
            "suite_inference": {
                "base_url": "http://example.com/v1",
                "api_key": "k",
                "model": "m",
            }
        }
        with mock.patch.object(inference.frappe, "conf", conf):
            self.assertIsNone(inference.get_config())

        local_conf = {
            "suite_inference": {
                "base_url": "http://127.0.0.1:8080/v1",
                "api_key": "k",
                "model": "m",
            }
        }
        with mock.patch.object(inference.frappe, "conf", local_conf):
            self.assertIsNotNone(inference.get_config())

    def test_falls_back_to_legacy_key_when_shared_absent(self):
        conf = {
            "meet_summary": {
                "base_url": "https://inference.staging.frappe.cloud/openai/v1",
                "api_key": "k",
                "model": "m",
            }
        }
        with mock.patch.object(inference.frappe, "conf", conf):
            self.assertIsNone(inference.get_config(task="meet_summary"))
            cfg = inference.get_config(task="meet_summary", fallback_key="meet_summary")
            assert cfg is not None
            self.assertEqual(cfg.model, "m")


if __name__ == "__main__":
    unittest.main()
