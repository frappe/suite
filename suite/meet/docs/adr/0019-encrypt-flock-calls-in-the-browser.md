# Encrypt Flock calls in the browser, with keys ordered by Suite

A call on Flock ([ADR 0016](0016-pin-the-media-backend-for-each-call.md)) can be end-to-end encrypted.
The browsers in the call agree on a key with MLS, and encrypt frames in the existing transform worker
through Finch's `onRtpSender` and `onRtpReceiver` hooks. Flock holds no encryption code and forwards
frames it cannot read. Suite carries the MLS messages, because it already admits participants, and Flock
would otherwise need to know about keys. The old SFU's key exchange was not reused: it asks one chosen
participant to commit and times them out, which needs a server that tracks who is slow.

## Consequences

- `suite/meet/call_keys.py` keeps the call's public key packages and commits in Redis for an hour, and
  never a key. Each epoch is written once and must follow the last one. When several browsers commit at
  the same time one wins and the others follow it. Only an admitted participant who holds the current key
  may commit; anyone admitted may start over with a new group, which locks nobody out for good.
- The first participant in the group commits a change. The next one steps in after two seconds, then the
  next. A browser that cannot follow a commit offers a new key package and is added again. A browser that
  waits 15 seconds, or finds nobody present with the key, starts over.
- People who left are removed in their own commit, before anyone is added, so a bad key package cannot keep
  them in the group. This needs `ts-mls` 1.6.4 or later: before that, someone removed alone could still work
  out the next key. That version refuses some valid joins after people have left
  ([#860](https://github.com/LukaJCB/ts-mls/issues/860)); the browser then offers a new package and joins.
- A key package is tried in a throwaway group first, and one that reuses a key the committing
  browser has seen is refused. Someone who joined later may not know an old key; reusing it only breaks the
  call for the person who does. If a change still cannot be made, that browser starts over.
- Joining or leaving changes the key. Browsers read frames under the old key for two seconds and switch
  what they send after half a second, so the change does not freeze video.
- A track is read only with the signing key of the participant Flock says owns it, and that key must match
  the one Suite holds for that participant. Flock also says which track is a camera and which is a screen,
  so a dishonest Flock could swap the two for one person.
- A browser that loses its place in the group sends nothing until it has a new key.
- A call keeps the encryption it started with. Turning encryption on during a call ends it, and
  everyone's page joins the encrypted call that opens next.
  Rooms with encryption on no longer fall back to the old SFU.
- Chat and poll text is sealed as `e2ee:<epoch>:<base64>`, and Suite refuses plain text in an encrypted
  call. Someone who joins later, or rejoins, cannot read text sent under earlier keys. Names, reactions and
  raised hands stay readable to Suite. Recording, transcription and captions stay off.
- Encrypted calls publish VP9 or VP8. Chromium decodes no video from AV1 or H.264 frames after this transform.
- The browser needs `RTCRtpScriptTransform`; others are asked to update before they enter.
- Suite and Flock together decide who is in the call, so both would have to be dishonest to add a hidden
  participant, and that participant would be in the group. The fingerprint shows that everyone shares one
  key, not who holds it.
