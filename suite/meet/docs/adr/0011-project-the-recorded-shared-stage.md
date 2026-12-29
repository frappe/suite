# Project the recorded Shared Stage in the recorder browser

Status: superseded by [ADR 0020](0020-run-every-call-on-flock.md). Kept for its reasons; the code it describes is gone.

The recorder browser owns recorded Shared Stage policy: the SFU supplies an authenticated recorder-safe projection, and one browser Module applies it to the standard Meet stores and `MeetingLayout`. SFU-owned layout and recorder branches inside the shared participant layout were rejected because they would spread recording policy away from the rendered capture and reduce reuse.

## Consequences

- The SFU returns one recorder-specific snapshot with a monotonic room-event cursor and sends subsequent projection events with ordered cursors and canonical SFU-observed timestamps.
- Initial capture readiness requires Recording Grant proof, Meet Room join, receive transport connection, snapshot and buffered-event reconciliation, playback attachment for every current producer, and one committed layout frame.
- Capture launch uses a two-step handshake. `prepare_capture` clears and buffers transient overlays and commits a clean frame; after FFmpeg launches and durably records its timestamp, `capture_started` releases only qualifying public chat and reactions.
- Persistent participant, media, screen-share, and raised-hand state survives the capture-start reset. Startup and interruption-period transient overlays do not enter the Recording Artifact.
- Recovery after a Recording Interruption repeats snapshot reconciliation, media attachment, transient reset, and rendered-frame readiness before a new capture epoch launches.
- Unknown or invalid recorder projection data fails closed into a Recording Interruption and fresh snapshot recovery within the existing deadline.
- Most tests drive snapshots, ordered events, synthetic media, and capture handshakes through the projection Module's Interface. One real SFU-to-browser-to-FFmpeg test decodes representative video frames and audio to verify the complete path.

## Conversational ranking

Each browser ranks its own call: sustained speakers, then raised hands (earliest
first), then people who spoke in the last two minutes, then cameras, then everyone
else in arrival order. Speech counts after about a second of actual sound, so a cough
does not. Each check hears 170 ms, four times a second, and quiet reduces the count
instead of clearing it: with 5 ms checks and a reset at every pause, a recorded
speaker at a quarter of normal volume usually never counted. Two people may see different orders; since ADR 0020 no server owns one.

### Stable seats

Ranking decides who has a tile, not where it is; raised hands are the one
exception, below. A browser keeps one order for
the whole call, shared by the gallery, the strip and every stage size. Separate
orders per size drifted apart, so a departure, a pin or the side panel reshuffled
everyone.

A tile changes hands only for a reason. A hidden speaker takes the lowest-ranked
seat not held by another speaker; a newly raised hand takes one from someone who is
neither speaking nor raising a hand; a camera that turns on takes one only from a
person with their camera off who has not spoken in the last two minutes. Losing
rank is not a reason: silence, a lowered hand or a camera turned off costs nobody their tile.
The entrant takes the exact place of the person who leaves it. A hand that has had
its seat does not reclaim it, otherwise it would alternate with a speaker on a phone.

Raised hands are shown first, earliest leading, so they are easy to find and form a
queue. The others keep their order behind them. This changes only what is shown:
everyone's place is kept, and lowering a hand returns that person to theirs.

A departure is filled by the next hidden person, or by the last tile when nobody is
hidden. When the stage shrinks, the lowest-ranked people step out and return to
their places when it grows. Among equals the last person let in leaves first, so room
that changes for a moment, as when a document opens, brings the same people back. A pinned person keeps their place for when they are
unpinned.

One calculation places every tile from the size of the stage, not the window:
gallery, pins and strip alike. Tiles take the rows and columns that show the
largest 16:9 picture. The strip sits beside a wide stage and below a tall one,
and nothing is placed outside the stage. CSS animates tiles between positions;
a tile's place in the page stays fixed, because moving a video element cancels
its animation and interrupts playback. A gradual resize that rearranges
nothing is followed without animation. The side panel takes its width at once, so
tiles make one move instead of chasing a moving edge.

Pinned layouts keep their panels in pin order. The newest pinned share or document takes the
main area alone; other pins then lead the strip, shares first. Strip column count is set by
stage capacity when the layout session starts. A join that overflows a
one-column strip widens it once to two columns, resetting its slots; departures
never narrow it, so the pinned panel resizes at most once per session.
