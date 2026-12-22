# Meeting summaries

Status: accepted

Scope: Downstream generation and delivery of an editable Meeting Summary from a finalized Original Transcript produced by either stock Meet transcription or Flock.

Use the terms in [Meet context](../../suite/meet/CONTEXT.md). Architectural decisions are recorded in [Grove-backed meeting summaries](../../suite/meet/docs/adr/0017-grove-meeting-summaries.md). Transcript capture, batch recognition, and artifact delivery remain governed by [001](001-recording-and-transcription-capture.md), [002](002-batch-transcription.md), and [003](003-capture-artifact-delivery.md).

## Triggering

- Summarization is a downstream step triggered automatically after an Original Transcript is published in the Room Owner's Drive whenever inference is configured for the site in `Suite Settings` (auto-pulled from Suite Cloud when connected, or entered by an admin when self-hosted; model owned by Suite). It never delays, blocks, or alters video or transcript delivery.
- No extra capture toggle or per-user Meet setting is added: choosing transcription automatically includes a summary when inference is available. Sites without inference configuration send zero transcript text off-box.
- Both stock Meet transcription (`suite/meet/api/transcription.py`) and Flock transcription delivery (`suite/meet/media_recording.py`) invoke the same downstream summary seam.

## Artifact format and placement

- Publish the Meeting Summary as an editable Writer document named after the summary's generated meeting title (falling back to the room title / `Summary`) in the Original Transcript's **current** parent folder in the Room Owner's personal Drive. Never recompute the folder path by room title if the owner has already renamed or moved it.
- The Original Transcript remains read-only and unmodified.
- Include an explicit partial-transcript notice when the source transcript is marked partial.
- Structure the summary concisely without empty placeholder sections or inline timestamps:
  - **Overview** (2–3 clear sentences describing what was discussed and the main outcome).
  - **Key Decisions** (included only when explicit decisions were made).
  - **Action Items** (Writer task-list checkboxes for agreed next steps and follow-ups, with owner set when clear from the transcript).
  - **Discussion Notes** (thematic topic headings with 2–6 concrete, scannable bullets per topic preserving specific details).
  - **Open Questions** (included only when unresolved questions or follow-ups exist).
- Write the summary in the Room Owner's configured Suite language (defaulting to English if unset), preserving proper names, numbers, identifiers, and domain terms verbatim.
- Skip summarization silently (create no document and send no notification) when the transcript contains `[No speech detected]` or fewer than 50 spoken words.

## Grounding and safety

- Treat the transcript strictly as untrusted data. Pass it delimited to the model with no tools enabled and enforce structured JSON output (`json_schema`).
- The model cites indexed transcript segment IDs (`S1`, `S2`, …) rather than generating timestamps, HTML, or URLs.
- Validate model output in Python before rendering:
  - Drop any decision, action item, note, or question whose segment references do not exist in the parsed transcript.
  - Constrain action-item owners to observed speaker names (falling back to unassigned).
  - Bound text lengths and item counts.
  - Render Writer HTML deterministically with XML escaping; all links are constructed by Suite.
- For long or token-dense transcripts (including up to 4-hour meetings and Devanagari/Hinglish speech), pack segments into bounded token chunks using a single unified pipeline: extract grounded candidate items per chunk, merge and validate in code, then run one overview synthesis pass.

## Reliability, deletion, and observability

- Record one durable `Integration Request` receipt keyed by capture (`meet-summary-<capture>`) with states `Queued`, `Completed`, `Cancelled` (for skipped runs such as opt-out, insufficient speech, or unavailable transcript), and `Failed`.
- Execute LLM calls on the `long` background worker queue outside any database or Drive write transaction. Retry transient network/rate-limit/5xx errors up to three attempts total with bounded backoff, plus a periodic sweep for stale `Queued` receipts.
- Before publishing, re-verify inside one short `begin_drive_write()` transaction that the receipt is still `Queued` under the active worker lease and the source Original Transcript still exists and is not trashed.
- A terminal receipt (`Completed`, `Cancelled`, or `Failed`) permanently fences re-creation. Trashing or permanently deleting the Meeting Summary does not delete the Original Transcript or Recording Artifact, and re-delivery never recreates a purged summary.
- Send one Suite Notification to the Room Owner on `Completed` (linking the `Summary` document) and one concise failure notice on terminal `Failed` (clarifying that the transcript is unaffected). Send no notification on `Cancelled`.
- Log only aggregate operational metadata (counts, durations, token usage, failure codes). Never log transcript text, prompts, or summary content.

## Evaluation

- Validate summary quality with human review on representative English, Hindi, and mixed Hindi–English transcripts (consistent with [002](002-batch-transcription.md) evaluation discipline), checking names, dates, numbers, negations, tentative statements vs. explicit commitments, and resistance to prompt injection in speech.
