# Downstream meeting summaries via OpenAI-compatible Grove inference

Date: 2026-12-16
Status: accepted

## Context

Meet already delivers a read-only `Original Transcript.txt` into the Room Owner's Drive for both stock Meet batch transcription (`suite/meet/api/transcription.py`) and Flock-backed calls (`suite/meet/media_recording.py`). Users want a concise, editable summary with checkable action items without mutating the verbatim transcript or introducing a third in-call capture toggle that Flock's browser capture API cannot carry.

[002-batch-transcription.md](../../../../specs/meet/002-batch-transcription.md) and [ADR 0013](0013-queued-self-hosted-transcription.md) prohibit sending meeting audio or text to third-party inference services for transcription. For meeting summaries, Suite sites will obtain keys and endpoints from `frappe/grove` (an OpenAI-compatible gateway) or an operator-managed OpenAI-compatible endpoint.

## Decision

1. **Single downstream seam in Suite (`suite/meet/summary.py`).** Both stock Meet (`_publish`) and Flock (`_deliver` on `transcription_completed`) call `summary.request(...)` right after committing transcript publication. Flock requires no protocol or media-engine changes.
2. **Shared OpenAI-compatible `json_schema` client in `suite/suite_core/inference.py` backed by `Suite Settings`.** Follows the same Single DocType + Suite Cloud pull pattern as Mailroom (`Mail Settings`) and Flock (`Meet Settings`): Suite Cloud provisions `base_url` + `api_key` via `tenant.get_inference_settings` (with automatic 401 rotation), self-hosted admins enter them in `Suite Settings`, and Suite owns model selection. This is an explicit, opt-in exception to ADR 0013 scoped strictly to Meeting Summaries when both inference config and the Room Owner's summary preference are enabled.
3. **Editable Writer document in the transcript's current parent folder.** Summaries are created via `suite.writer.create_document` using deterministically escaped HTML generated from validated JSON (segment-ID grounding, observed-speaker owner checks, Suite-only links).
4. **Durable `Integration Request` receipts (`meet-summary:<capture>`).** Reuse the receipt + `long` worker + periodic sweep pattern from `media_recording.py` rather than introducing a new DocType. Terminal receipts (`Completed`, `Skipped`, `Failed`) fence duplicate creation and purge resurrection.

## Consequences

- Stock Meet and Flock achieve full summary parity with one codebase and no Flock changes.
- Transcript and video delivery remain completely isolated from LLM latency or outages.
- Model output never touches raw HTML or unvalidated timestamps, preventing XML parse crashes and prompt-injected links or hallucinated commitments.
- Summarization uses `frappe/grove` / configured OpenAI-compatible endpoints only for opted-in Room Owners on configured sites; sites without `meet_summary` config send zero transcript text off-box.
