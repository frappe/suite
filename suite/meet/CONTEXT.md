# Meet

Meet provides persistent rooms in which participants communicate through live audio, video, screen sharing, chat, and other shared-stage interactions.

Meet's Drive dependency follows [`ARCHITECTURE.md`](../../ARCHITECTURE.md):
Meet calls `from suite import drive` for Personal Root lookup, reservations,
usage, and completed artifact creation. It does not import Drive quota,
storage, DocType, HTTP, or WebDAV implementation modules.

## Language

**Transcript**:
A saved text account of speech available after the conversation, owned by the Room Owner and available to others through explicit sharing.
_Avoid_: Live Captions, Recording Artifact

**Original Transcript**:
A Transcript that preserves the languages spoken, their substantive meaning and participant attribution, rather than translating the conversation into another language.
_Avoid_: Raw Model Output, Translation

**Meeting Summary**:
An editable Writer document generated downstream from a finalized Original Transcript for an opted-in Room Owner, placed beside the transcript in Drive without altering the verbatim record.
_Avoid_: Transcript, Live Notes

**Transcription Capture**:
One continuous interval of collecting participant speech for an Original Transcript, independent of video recording.
_Avoid_: Recording Session, Meeting Session

**Transcription Job**:
The queued or running work to produce an Original Transcript from captured speech, including retries before its delivery outcome is available.
_Avoid_: Transcript, Recording Session

**Meet Room**:
A persistent joinable space whose membership and meeting policies survive individual calls.
_Avoid_: Meeting Session, Call

**Participant Connection**:
One browser endpoint's live connection to a Meet Room, from join setup through cleanup. A participant switches explicitly when joining from another tab or device.
_Avoid_: Meeting Session

**Recording Session**:
One continuous interval beginning when the Recorder Endpoint is ready to capture the Shared Stage and ending when recording stops.
_Avoid_: Recording Job, Recording File

**Recording Artifact**:
A valid complete or partial composed video produced after a Recording Session ends.
_Avoid_: Recording Session, Raw Tracks

**Partial Artifact**:
A Recording Artifact known to omit part of its Recording Session because capture was interrupted or ended unexpectedly.
_Avoid_: Failed Recording, Recording Segment

**Room Owner**:
The user who owns the Meet Room and the Recording Artifacts and Transcripts produced in it.
_Avoid_: Recording Initiator

**Recording Initiator**:
The host or co-host who starts a Recording Session, whether or not they own the Meet Room.
_Avoid_: Room Owner

**Recorder Endpoint**:
A non-participant system endpoint that observes a Meet Room to produce a Recording Artifact.
_Avoid_: Participant, Recording Initiator

**Shared Stage**:
The participant-visible meeting presentation composed from shared media and room-wide interactions.
_Avoid_: Host View, Meeting Controls

**Recording Notice**:
The informational participant-facing announcement that a Recording Session is starting or already active.
_Avoid_: Consent, Opt-in

**End-to-End Encryption**:
A Meet Room policy under which only admitted participant endpoints may decrypt live media.
_Avoid_: Server-side Encryption

## Relationships

- Recording and transcription are independently selectable outputs of one capture flow; a Transcript does not require a Recording Artifact.
- A Transcript and a Recording Artifact from the same capture may become available independently; failure of one does not discard a usable result from the other.
- A Transcription Capture produces at most one Original Transcript, preserving the languages spoken. Its availability remains independent of video.
- Only usable complete or explicitly partial Original Transcripts appear in Drive. Recognition progress alone is not a delivered Transcript.
- Global recording availability gates new sessions; disabling it does not interrupt an active Recording Session.
- An authenticated participant has at most one active **Participant Connection** to a Meet Room and switches explicitly between tabs or devices.
- A **Meet Room** can have many **Recording Sessions** over its lifetime.
- A **Recording Session** produces at most one **Recording Artifact**.
- A **Recording Session** may exist without a **Recording Artifact** while it is active or processing, or after an unrecoverable failure.
- A Recording Session with one or more known capture gaps produces one **Partial Artifact**, not multiple artifacts.
- A **Partial Artifact** omits known gaps from playback and records their session timestamps as metadata; it does not synthesize filler media.
- A failed **Recording Session** with no Recording Artifact is retained for 30 days and then deleted automatically.
- A **Recording Artifact** belongs to exactly one **Room Owner**.
- A **Recording Artifact** appears in Drive only after its video is valid and ready.
- New **Recording Artifacts** and **Transcripts** from one capture are grouped under its Meet Room title and capture start time; existing artifacts keep their placement.
- Suite Notifications deliver the video outcome to the **Recording Initiator** and the transcription outcome to the **Room Owner**. Artifact access follows Drive permissions.
- Trashing a **Recording Artifact** follows normal reversible Drive behavior; permanently deleting it also deletes its Recording Session metadata.
- A **Recording Initiator** controls a **Recording Session** but does not thereby own its **Recording Artifact**.
- A **Recorder Endpoint** observes the **Shared Stage** but does not count as a participant or keep the room human-occupied.
- A **Recording Artifact** contains the **Shared Stage**, including public chat messages sent after artifact capture begins but not earlier chat or messages sent during recorder startup.
- A **Content Share** reaches the **Recorder Endpoint** only as a card (title, Sharer name, kind) that Suite tells Flock; the recorder never opens the document.
- The **Recorder Endpoint** never appears as a tile in the recorded Shared Stage.
- A **Recording Notice** informs participants but does not represent explicit individual consent.
- A **Recording Notice** and live recording indicator appear immediately when the Recorder Endpoint is ready to capture and the Recording Session begins; there is no countdown.
- A late joiner's media may enter an active **Recording Session** immediately; a **Recording Notice** does not gate publication.
- An **End-to-End Encryption** Meet Room cannot start a Recording Session.
- Turning **End-to-End Encryption** on during a call applies to the next call, so an active **Recording Session** continues.

## Call layout

Meet keeps participant video references stable across layout changes to avoid detaching and reattaching active video. Tiles hidden by the grid stay mounted so they can animate smoothly when they become visible again.

## Example Dialogue

> **Dev:** "If a co-host starts recording and stops it ten minutes later, who owns the video?"
> **Domain expert:** "That is one Recording Session. Its Recording Artifact belongs to the Room Owner, not the Recording Initiator. Starting again creates another Recording Session and another Recording Artifact."

## Flagged Ambiguities

- "Meeting" was used for both the persistent room and a live occurrence. Resolved: **Meet Room** is the durable domain entity; recording does not introduce a separate live Meeting Session entity.
- "Recording" was used for both the active interval and its resulting video. Resolved: **Recording Session** is the interval; **Recording Artifact** is the video.
- "Consent" was used for participant notification. Resolved: the MVP provides a **Recording Notice**, not explicit participant opt-in.
