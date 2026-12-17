# Own the Content Share in Suite, outside the media backends

A Content Share ([spec 006](../../../../specs/meet/006-content-share.md)) is one Drive document
presented to a Meet Room's call. Suite owns it in a `Meet Content Share` row, so it behaves the
same on the Meet SFU and on the alternate backend of [ADR 0016](0016-pin-the-media-backend-for-each-call.md),
and neither backend changes. Relaying it through each backend's room channel, as polls and chat do,
was rejected: it would need the same state, admission and recovery twice, and the SFU cannot revoke a
Drive link.

## Consequences

- A Meet Room has at most one Active Content Share. Start, replace, role change and stop run under the
  Meet Room lock.
- Admission is the room's own: a signed-in member who is not banned, or a guest whose lease is
  admitted. A member who left the call may rejoin it, so live presence adds nothing for them, and
  neither backend's connection proof is needed.
- The Call Grant is an ordinary Drive share link minted as the Sharer through `suite.drive`. Suite
  keeps the token in the row and returns it only to an admitted participant's `current` request. The
  realtime `meeting:content_share` event carries the share without its token, to every member and
  admitted guest, who then ask for it.
- When Drive refuses the link (the Sharer lacks Manage, or workspace public links are off) the share
  goes ahead without one, and participants see the document through their own access.
- The Sharer's browser keeps the share alive. A share not kept alive for 90 seconds is ended by the
  per-minute scheduler, which covers a Sharer who leaves, closes the tab or loses the connection, and a
  call that ends with them. A reconnect inside that window keeps the share.
- Ending a share revokes its link as the Sharer. If that fails, because the Sharer has since lost
  Manage, the link's four-hour expiry ends it.
- Banning a guest rotates the link and advances the share's version, so the others ask for the new
  token and the banned guest is refused. Removing a member without a ban does not rotate: they may
  rejoin.
