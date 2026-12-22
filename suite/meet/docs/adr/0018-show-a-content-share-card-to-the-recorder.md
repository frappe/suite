# Show the recorder a Content Share card, told to the SFU by Suite

A Recording Artifact shows a Content Share ([ADR 0017](0017-own-content-share-in-suite.md)) as a card:
the document's title, the Sharer's name and the kind of document, in the tile the share holds on the
stage. The Recorder Endpoint never opens the document. Suite, which owns the share, tells the SFU the
card with a short-lived token signed with the SFU secret, and the SFU carries it to the recorder in the
recorder projection of [ADR 0011](0011-project-the-recorded-shared-stage.md). Two alternatives were
rejected: giving the recorder a Call Grant, which would put a live Drive credential in the recorder,
and having the Sharer's browser relay the card through the SFU's room channel, which a participant
could forge and which stops when the Sharer's tab does.

## Consequences

- `POST /v1/content-shares` on the SFU takes a token of type `meet-content-share+jwt` for audience
  `meet-content-share`, signed with `sfu_secret`, at most two minutes long. Its claims name the site,
  the room, a card or `null`, and a microsecond sequence. The SFU keeps the card with the highest
  sequence for `site::room` and drops it with the room.
- The card holds the title (at most 200 characters), the Sharer's name (at most 140) and one of
  `document`, `spreadsheet`, `presentation` or `whiteboard`, and nothing else; the SFU and the recorder
  both refuse a card with any other field.
- The recorder projection becomes version 2 (ADR 0009): the snapshot may carry `content_share`, and a
  `content_share` payload sets or clears it. The recorder accepts versions 1 and 2, and a version 1
  message may carry neither. `recording/contracts/recorder-stage-v2.json` holds the vectors. Deploy
  the recorder browser before the SFU, so no recorder meets a version it refuses.
- Suite tells the card after each share change commits, and again on each keep-alive, so an SFU that
  restarts learns the card back within 30 seconds. Telling is best effort and never fails the share.
- The recorder pins the card like the live tile.
- A call on Flock (ADR 0016) has Flock's own recorder. Suite tells Flock the same card through
  `POST /v1/recording/content-share` with the site's Flock secret and the call's session, and Flock
  drops it 90 seconds after it was last told. Flock gives a screen share the main tile over the card. A
  site with recording off sends Flock no card, only removals.
