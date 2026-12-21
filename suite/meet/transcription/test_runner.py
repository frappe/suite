"""Unit tests for gateway-backed Meet batch transcription via suite_core.inference."""

from __future__ import annotations

import hashlib
import io
import unittest
import wave
from unittest.mock import Mock, patch

import frappe

from suite.meet.transcription import client
from suite.meet.transcription.client import TranscriptionError
from suite.suite_core import inference


class TestTranscriptionGatewayClient(unittest.TestCase):
    def test_pcm_to_wav_produces_valid_mono_16bit_header(self):
        pcm = b"\x01\x00\x02\x00" * 100
        wav_bytes = client.pcm_to_wav(pcm, sample_rate=24000)
        with wave.open(io.BytesIO(wav_bytes), "rb") as w:
            self.assertEqual((w.getnchannels(), w.getsampwidth(), w.getframerate()), (1, 2, 24000))
            self.assertEqual(w.readframes(w.getnframes()), pcm)

    def test_digital_silence_bypasses_http_call(self):
        with patch("suite.suite_core.inference.requests.post") as post:
            self.assertEqual(client.transcribe_pcm(b"\x00" * 4800), "")
        post.assert_not_called()

    def test_transcribe_pcm_reuses_suite_core_inference_config_and_posts_wav(self):
        cfg = inference.InferenceConfig(
            base_url="https://gateway.example.com/openai/v1",
            api_key="gw-secret",
            model="openai/gpt-6-luna",
            source="manual",
        )
        resp = Mock(status_code=200)
        resp.json.return_value = {"text": "  hello world  ", "usage": {"type": "duration", "seconds": 1.0}}
        with (
            patch.object(frappe, "conf", {}),
            patch("suite.suite_core.inference.get_config", return_value=cfg),
            patch("suite.suite_core.inference.requests.post", return_value=resp) as post,
        ):
            text = client.transcribe_pcm(b"\x10\x00" * 480, sample_rate=24000)
        self.assertEqual(text, "hello world")
        self.assertEqual(post.call_args.args[0], "https://gateway.example.com/openai/v1/audio/transcriptions")
        self.assertEqual(post.call_args.kwargs["headers"], {"Authorization": "Bearer gw-secret"})
        self.assertEqual(post.call_args.kwargs["data"], {"model": "morph/transcribe"})

    def test_transcribe_audio_rotates_key_once_on_401_for_suite_cloud(self):
        cfg = inference.InferenceConfig(
            base_url="https://old.example.com/openai/v1",
            api_key="old-key",
            model="morph/transcribe",
            source="suite_cloud",
        )
        first = Mock(status_code=401)
        second = Mock(status_code=200)
        second.json.return_value = {"text": "rotated ok"}
        with (
            patch("suite.suite_core.inference.requests.post", side_effect=[first, second]) as post,
            patch(
                "suite.suite_core.inference.fetch_from_suite_cloud",
                return_value=("https://new.example.com/openai/v1", "new-key", "tenant"),
            ),
            patch("suite.suite_core.inference.frappe.enqueue") as enqueue,
        ):
            text = inference.transcribe_audio(cfg, audio=b"RIFF", model="morph/transcribe")
        self.assertEqual(text, "rotated ok")
        self.assertEqual(post.call_count, 2)
        self.assertEqual(post.call_args_list[1].kwargs["headers"], {"Authorization": "Bearer new-key"})
        enqueue.assert_called_once()

    def test_transcribe_pcm_classifies_transient_and_terminal_errors(self):
        cfg = inference.InferenceConfig(
            base_url="https://gateway.example.com/openai/v1",
            api_key="gw-secret",
            model="morph/transcribe",
            source="manual",
        )
        for status, transient in ((408, True), (429, True), (503, True), (400, False)):
            resp = Mock(status_code=status)
            with (
                patch.object(frappe, "conf", {}),
                patch("suite.suite_core.inference.get_config", return_value=cfg),
                patch("suite.suite_core.inference.requests.post", return_value=resp),
                self.assertRaises(TranscriptionError) as ctx,
            ):
                client.transcribe_pcm(b"\x10\x00" * 100)
            self.assertEqual(ctx.exception.transient, transient)

    def test_download_source_verifies_size_and_sha256(self):
        pcm = b"\x01\x02" * 50
        seg = {
            "url": "https://rec.example.com/seg",
            "authorization": "Bearer tok",
            "size": len(pcm),
            "sha256": hashlib.sha256(pcm).hexdigest(),
        }
        ok_resp = Mock(status_code=200, ok=True)
        ok_resp.__enter__ = Mock(return_value=ok_resp)
        ok_resp.__exit__ = Mock(return_value=False)
        ok_resp.iter_content.return_value = [pcm[:40], pcm[40:]]
        with patch("suite.meet.transcription.client.requests.get", return_value=ok_resp):
            self.assertEqual(client.download_source(seg), pcm)

        bad_resp = Mock(status_code=200, ok=True)
        bad_resp.__enter__ = Mock(return_value=bad_resp)
        bad_resp.__exit__ = Mock(return_value=False)
        bad_resp.iter_content.return_value = [b"\xff" * len(pcm)]
        with (
            patch("suite.meet.transcription.client.requests.get", return_value=bad_resp),
            self.assertRaises(TranscriptionError) as ctx,
        ):
            client.download_source(seg)
        self.assertEqual(ctx.exception.code, "source_integrity_mismatch")
        self.assertFalse(ctx.exception.transient)

        oversized_resp = Mock(status_code=200, ok=True)
        oversized_resp.__enter__ = Mock(return_value=oversized_resp)
        oversized_resp.__exit__ = Mock(return_value=False)
        oversized_resp.iter_content.return_value = [b"\x01" * (len(pcm) + 1)]
        with (
            patch("suite.meet.transcription.client.requests.get", return_value=oversized_resp),
            self.assertRaises(TranscriptionError) as ctx,
        ):
            client.download_source(seg)
        self.assertEqual(ctx.exception.code, "source_integrity_mismatch")
        self.assertFalse(ctx.exception.transient)

    def test_enqueue_passes_transcription_job_not_reserved_job_name(self):
        from suite.meet.transcription import runner

        with patch("suite.meet.transcription.runner.frappe.enqueue") as enqueue:
            runner.enqueue("MTJ-0001")
        kwargs = enqueue.call_args.kwargs
        self.assertEqual(kwargs["transcription_job"], "MTJ-0001")
        self.assertNotIn("job_name", kwargs)
        self.assertEqual(kwargs["job_id"], "meet-transcription:MTJ-0001")
        self.assertTrue(kwargs["deduplicate"])

    def test_owns_lease_requires_matching_token_hash_and_processing_status(self):
        from suite.meet.transcription import runner

        token_hash = hashlib.sha256(b"tok-1").hexdigest()
        other_hash = hashlib.sha256(b"tok-2").hexdigest()
        doc = frappe._dict(status="Processing", lease_token_hash=token_hash)
        self.assertTrue(runner._owns_lease(doc, token_hash))
        self.assertFalse(runner._owns_lease(doc, other_hash))
        self.assertFalse(
            runner._owns_lease(frappe._dict(status="Queued", lease_token_hash=token_hash), token_hash)
        )
