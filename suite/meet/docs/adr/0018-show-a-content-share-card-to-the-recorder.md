# Show the recorder a Content Share card, told to Flock by Suite

A Recording Artifact shows a Content Share ([ADR 0017](0017-own-content-share-in-suite.md)) as a card:
the document's title, the Sharer's name and the kind of document, in the tile the share holds on the
stage. The Recorder Endpoint never opens the document. Suite, which owns the share, tells Flock the
card, and Flock's recorder shows it. Two alternatives were rejected: giving the recorder a Call Grant,
which would put a live Drive credential in the recorder, and having the Sharer's browser relay the card
through the call, which a participant could forge and which stops when the Sharer's tab does.

## Consequences

- Suite calls `POST /v1/recording/content-share` with the site's Flock secret, the call's session, a
  card or `null`, and a microsecond sequence. Flock keeps the card with the highest sequence and drops
  it 90 seconds after it was last told.
- The card holds the title (at most 200 characters), the Sharer's name (at most 140) and one of
  `document`, `spreadsheet`, `presentation` or `whiteboard`, and nothing else.
- Suite tells the card after each share change commits, and again on each keep-alive, so a Flock that
  restarts learns the card back within 30 seconds. Telling is best effort and never fails the share.
- Flock gives a screen share the main tile over the card. A site with recording off sends Flock no
  card, only removals.
