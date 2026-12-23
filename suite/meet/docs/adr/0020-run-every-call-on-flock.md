# Run every call on Flock

Meet had two media backends: its own SFU, recorder and transcription service in this repository, and
Flock. Both needed the same admission, encryption, recording and recovery work. Every call now runs on
Flock, and Meet's own services, their site configuration and their browser client are removed.

## Consequences

- A site gets calls through its Suite Cloud connection, which provides the Flock project. A site
  without one keeps rooms, scheduling and earlier recordings, but its call page says calls are not
  available.
- Flock records, transcribes and captions. Suite stores a finished output in the Room Owner's Drive
  when Flock reports it (`suite/meet/media_recording.py`).
- Recordings the old recorder had not finished are marked as failed and their Drive reservation is
  released. Finished recordings and transcripts stay in Drive. `Meet Recording` and `Meet Transcription
  Job` keep the earlier records and get no new ones; an earlier record is deleted once its file is
  purged from Drive.
- `E2EE Device Key` is dropped. It bound a browser to a user for the old SFU's key exchange. Flock
  calls take the user from Suite's own admission
  ([ADR 0019](0019-encrypt-flock-calls-in-the-browser.md)).
- Rejected: keeping the old SFU as a fallback. A call cannot move between the two, so a fallback would
  split a room, and keeping it working would cost as much as running it.
