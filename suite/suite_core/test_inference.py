"""Tests for shared Suite Settings inference config, Suite Cloud pull, guard, and 401 rotation."""

from __future__ import annotations

import json
import unittest
from unittest import mock

import requests

from suite.suite_core import inference


class TestSuiteInference(unittest.TestCase):
    def test_self_hosted_reads_suite_settings_and_honors_default_model(self):
        with (
            mock.patch.object(
                inference,
                "_stored_settings",
                return_value=(
                    "https://inference.staging.frappe.cloud/openai/v1",
                    "manual-key",
                    None,
                    None,
                ),
            ),
            mock.patch.object(inference, "_suite_cloud_origin", return_value=None),
            mock.patch.object(inference, "is_suite_cloud_configured", return_value=False),
        ):
            cfg = inference.get_config(default_model="openai/custom-model")
        assert cfg is not None
        self.assertEqual(
            (cfg.source, cfg.api_key, cfg.model), ("manual", "manual-key", "openai/custom-model")
        )

    def test_rejects_stale_tenant_source_pulls_and_rotates_endpoint_and_key_on_401(self):
        fake_cache = mock.Mock(get_value=mock.Mock(return_value=None))

        def sc_resp(base: str, key: str):
            return mock.Mock(
                ok=True,
                content=b"1",
                json=lambda: {"data": {"base_url": base, "api_key": key}},
            )

        ok_llm = mock.Mock(
            status_code=200,
            json=lambda: {
                "choices": [{"message": {"content": json.dumps({"ok": True})}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
            },
        )
        fake_session = mock.Mock()
        fake_session.headers = {}
        fake_session.get.side_effect = [
            sc_resp("https://grove-a.example/openai/v1/", "old-key"),
            sc_resp("https://grove-b.example/openai/v1/", "new-key"),
        ]
        with (
            mock.patch.object(
                inference,
                "_stored_settings",
                return_value=(
                    "https://old.example/v1",
                    "stale-key",
                    None,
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
            mock.patch.object(inference.requests, "Session", return_value=fake_session),
            mock.patch.object(
                inference.requests, "post", side_effect=[mock.Mock(status_code=401), ok_llm]
            ) as post,
        ):
            cfg = inference.get_config()
            assert cfg is not None
            self.assertEqual(
                (cfg.source, cfg.base_url, cfg.api_key),
                ("suite_cloud", "https://grove-a.example/openai/v1", "old-key"),
            )
            result = inference.chat_json_result(cfg, system="s", user_content="u", json_schema={"name": "x"})
            self.assertEqual(result.data, {"ok": True})
            self.assertEqual(result.config.base_url, "https://grove-b.example/openai/v1")
            self.assertEqual(result.config.api_key, "new-key")
            self.assertEqual(result.usage["prompt_tokens"], 10)
            self.assertEqual(post.call_count, 2)
            self.assertEqual(post.call_args.args[0], "https://grove-b.example/openai/v1/chat/completions")
            self.assertEqual(post.call_args.kwargs["headers"]["Authorization"], "Bearer new-key")
            self.assertEqual(enqueue.call_count, 2)

    def test_transient_suite_cloud_errors_do_not_wipe_saved_credentials(self):
        fake_session = mock.Mock()
        fake_session.headers = {}
        bad_json_resp = mock.Mock(ok=True, content=b"<html>502</html>")
        bad_json_resp.json.side_effect = ValueError("not json")
        fake_session.get.side_effect = [
            requests.ConnectionError("down"),
            mock.Mock(ok=False, status_code=503),
            bad_json_resp,
        ]
        with (
            mock.patch.object(
                inference,
                "_suite_cloud_origin",
                return_value=("https://cloud.test", "t1", "sec", "t1 at https://cloud.test"),
            ),
            mock.patch.object(inference.requests, "Session", return_value=fake_session),
            mock.patch.object(inference, "_save_connection") as save_conn,
        ):
            for _ in range(3):
                with self.assertRaises(inference.TransientInferenceError):
                    inference.refresh()
            save_conn.assert_not_called()

    def test_authoritative_none_sets_negative_cache_cooldown(self):
        fake_cache = mock.Mock(get_value=mock.Mock(return_value=None))
        fake_session = mock.Mock()
        fake_session.headers = {}
        fake_session.get.return_value = mock.Mock(ok=True, content=b"{}", json=lambda: {"data": None})
        with (
            mock.patch.object(inference, "_stored_settings", return_value=(None, None, None, None)),
            mock.patch.object(
                inference,
                "_suite_cloud_origin",
                return_value=("https://cloud.test", "t1", "sec", "t1 at https://cloud.test"),
            ),
            mock.patch.object(inference.frappe, "cache", fake_cache),
            mock.patch.object(inference.requests, "Session", return_value=fake_session),
        ):
            self.assertIsNone(inference.get_config())
            fake_cache.set_value.assert_called_once_with(
                inference.RETRY_KEY, 1, expires_in_sec=inference.RETRY_COOLDOWN_SECONDS
            )

    def test_save_connection_persists_password_mask_and_keep_connection_protects_managed_fields(self):
        fake_db = mock.Mock()
        fake_db.get_value.return_value = {
            "inference_base_url": "https://grove.cloud/openai/v1",
            "inference_api_key": "********",
            "inference_connection_source": "t1 at https://cloud.test",
        }
        with (
            mock.patch.object(inference.frappe, "db", fake_db),
            mock.patch.object(inference.frappe, "clear_document_cache"),
            mock.patch.object(inference, "set_encrypted_password") as set_pw,
        ):
            inference._save_connection(
                "https://grove.cloud/openai/v1", "secret12", "t1 at https://cloud.test"
            )
            set_pw.assert_called_once_with(
                inference.SETTINGS, inference.SETTINGS, "secret12", fieldname=inference.SECRET_FIELD
            )
            saved_values = fake_db.set_single_value.call_args.args[1]
            self.assertEqual(saved_values[inference.SECRET_FIELD], "********")

        doc = mock.MagicMock()
        with (
            mock.patch.object(inference, "is_suite_cloud_configured", return_value=True),
            mock.patch.object(inference.frappe, "db", fake_db),
        ):
            inference.keep_connection(doc)
            doc.update.assert_called_once_with(fake_db.get_value.return_value)

        disconnected = mock.MagicMock()
        disconnected.get.return_value = "t1 at https://cloud.test"
        with mock.patch.object(inference, "is_suite_cloud_configured", return_value=False):
            inference.keep_connection(disconnected)
            self.assertEqual(disconnected.inference_connection_source, "")

    def test_valid_base_url_blocks_http_localhost_for_suite_cloud_but_allows_manual(self):
        self.assertIsNone(inference._valid_base_url("http://localhost:8080/v1", allow_localhost=False))
        self.assertEqual(
            inference._valid_base_url("http://localhost:8080/v1/", allow_localhost=True),
            "http://localhost:8080/v1",
        )
        self.assertIsNone(inference._valid_base_url("http://evil.example/v1", allow_localhost=True))


if __name__ == "__main__":
    unittest.main()
