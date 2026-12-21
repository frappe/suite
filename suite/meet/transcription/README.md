# Meet transcription backend

This package connects the existing capture controls to recorder source storage, a durable per-site Frappe queue (`suite.meet.transcription.runner`), and publication to the Room Owner's personal Drive with standard Drive permissions. Batch transcription runs as a Frappe `long`-queue background job using the shared `suite_core.inference` OpenAI-compatible gateway (`morph/transcribe` by default).

New captures deliver one `Original Transcript.txt`, preserving English, Hindi and code-switching without translation. Existing delivered artifacts retain their filenames and identities. Enable `transcription_enabled` and configure inference credentials in `Suite Settings` (or Suite Cloud) for each site.

## Site configuration

Keep secrets in protected site configuration. Never expose them in browser responses or logs.

| Setting | Meaning / default |
| --- | --- |
| `transcription_enabled` | Opt-in feature gate; disabled by default. The existing Meet recording setting gates the shared capture action. |
| `recorder_server_url` | HTTPS recorder origin, with no path/query/redirect. Loopback HTTP is supported for development. Reuses `recorder_secret`. |
| `sfu_server_url` | HTTPS SFU origin, with no path/query/redirect. Reuses `sfu_secret`. |
| `recorder_site_origin` | Public site origin bound into recorder and SFU capabilities. Defaults to the site's configured URL. |
| `transcription_max_concurrent` | Simultaneously capturing source intervals per site; default 2. |
| `transcription_max_queued_audio_seconds` | Admission ceiling for queued plus processing speaker-audio seconds; default 86,400. |
| `transcription_capture_max_bytes` | Reserved persistent-source allowance per capture; default 2 GiB. PCM16 mono 24 kHz uses 48,000 bytes per speaker second. |
| `transcription_max_source_bytes` | Site-wide retained/reserved source allowance; default 10 GiB. |

Defaults bound resource use; tune them for the available storage and processing capacity. Set recorder-wide storage/concurrency limits independently. The SFU must allowlist the recorder origin using `TRANSCRIPTION_RECORDER_ORIGIN`.

## Background runner

`suite.meet.transcription.runner.process_job` runs on Frappe's `long` queue with SHA-256 lease fencing (300-second lease, renewed per segment) and 600-second time slices so long meetings re-enqueue cleanly with a continuation cursor.

- Segments are downloaded from the recorder using short-lived source capabilities and sent to `suite_core.inference.transcribe_audio` (`/audio/transcriptions`).
- Transient errors checkpoint progress and retry after 60, 300, and 1,800 seconds. A fourth failure is terminal; retained successful segments produce a partial transcript.
- The minute scheduler reconciles retained capture manifests, SFU restarts, abandoned leases, bounded retries, source deletion, and owner notifications. Operators may call `operator_retry` as a System Manager only while failed source audio remains within its seven-day retention window.

## Storage and deletion

Source audio remains on the recorder's existing persistent volume. Completed results use deterministic publication and capture-folder identities, private Drive permission boundaries, and normal Drive trash/restore. Permanent deletion revokes leases and clears speech metadata before source purge; stale completions cannot recreate a transcript. Video and transcription source cleanup remain independent.

Generated text cannot be overwritten through Drive uploads, version restores, or WebDAV. Owners may rename, move, share, trash, restore, permanently delete, or download a copy. Existing `Meet Recordings` artifacts retain their original locations; captures using the new contract use `Meet/<room + start + capture identity>/Recording.mp4` and/or `Original Transcript.txt`.

## Verification

Run standalone validation with `python3 -m unittest suite.meet.transcription.test_protocol suite.meet.transcription.test_runner`. Run Frappe integration tests from a configured bench test site with `bench --site <test-site> run-tests --app suite --module suite.meet.api.test.test_transcription`.
