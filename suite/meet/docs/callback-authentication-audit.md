# Meet callback authentication

All 15 handlers below are guest-whitelisted POST methods. They require service
credentials independently of the Frappe session.

## Recording

The nine callback handlers use an HS256 bearer JWT in
`X-Meet-Recorder-Authorization` signed with the site's `recorder_secret`.
The JWT binds the site, recording, recorder job, operation, operation identifier,
protocol version, and exact body SHA-256. The verifier checks the token's
30-second lifetime, the stored recorder job, and a replay nonce in the site
cache. JSON callbacks validate the exact payload schema. The binary upload
validates the query, byte count, content type, and chunk digest.

Finalization status uses the same header and site secret with a dedicated JWT
type, audience, body schema, and replay namespace. It requires both operation
fields to be `status` and verifies the recording and job against the request
and stored job.

| Handler | Operation identifier |
| --- | --- |
| `recorder_startup_progress` | Event sequence |
| `recorder_interrupted` | Event sequence |
| `recorder_segment_progress` | Cumulative captured bytes |
| `recorder_replacement_ready` | Event sequence |
| `recorder_recovered` | Event sequence |
| `recorder_stopped` | Event sequence |
| `recorder_upload_chunk` | Offset and chunk digest |
| `recorder_complete_upload` | Event sequence |
| `recorder_finalization_status` | Fixed `status` |
| `recorder_failed` | Event sequence |

Prior coverage is in [callback security tests](../api/test/test_callback_security.py),
[recording tests](../api/test/test_recording.py), and
[recording reliability tests](../api/test/test_recording_reliability.py).
The shared verifier already has coverage for malformed credentials, scope and
payload binding, and replay. Those tests exercise the verifier directly.

## Transcription

All five worker handlers require `X-Meet-Transcription-Authorization` to equal
`Bearer ` followed by the configured `transcription_worker_secret`. The
configured secret must be at least 32 characters, and the comparison uses
`hmac.compare_digest`. Job-specific handlers apply lease checks after worker
authentication. Completion also has a terminal-result retry path with its own
lease binding.

| Handler | Additional authorization |
| --- | --- |
| `queue_status` | None |
| `claim` | None |
| `heartbeat` | Worker-bound job lease |
| `complete` | Worker-bound job lease or matching terminal retry |
| `fail` | Worker-bound job lease |

Prior coverage is in the [transcription API tests](../api/test/test_transcription.py).

[Handler refusal tests](../api/test/test_callback_authentication.py) cover missing service credentials for the remaining handlers. They call the decorated methods directly and check that authentication stops the request before the recording or transcription work begins.
