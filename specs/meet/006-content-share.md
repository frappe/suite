# Content share

Status: proposed

Scope: sharing a Writer document, Sheet, Slides deck or Drawing into a live Meet
call as a stage tile that renders the product's own document surface in a
focused mode. No media streams are exchanged; each participant's browser renders
and edits the document through the content layer, as it would in the product.

Related: [Meet context](../../suite/meet/CONTEXT.md) (Shared Stage, Recorder
Endpoint), [ADR 0011](../../suite/meet/docs/adr/0011-project-the-recorded-shared-stage.md),
[ADR 0022](../../suite/meet/docs/adr/0022-rank-and-place-tiles-in-the-browser.md),
[ADR 0016](../../suite/meet/docs/adr/0016-pin-the-media-backend-for-each-call.md),
`frontend/CONTEXT.md` (Document surface, Guest surface).

## Language

**Content Share**: one interval during which a participant presents one Drive
content document on the Shared Stage. _Avoid_: Screen share, Embed.

**Sharer**: the participant who started the Content Share.

**Call Grant**: the temporary Drive access a Content Share gives the call's
admitted participants. _Avoid_: Share, Invite.

**Focused surface**: a product's document surface without the Drive title bar,
side panels or navigation, showing only what the call needs.

**Follow**: a participant's local choice to mirror the Sharer's place instead of
moving independently: their slide in Slides, their sheet tab in Sheets, and their
caret in Writer.

## Behavior

### Starting and stopping

- The toolbar's Present menu offers "Share a document" beside "Share screen".
  It opens a picker with recent and searchable Drive documents of the supported
  types and "New" for each type. A new document is created in the Sharer's
  Personal Root under a "Meet" folder, titled after the Meet Room.
- The Sharer chooses what participants may do: **View** or **Edit**. The choice
  can change during the share.
- A call has at most one Content Share, as with the auto-pinned screen share
  today. Starting one while another is active asks to replace it. A screen share
  and a Content Share may coexist; both auto-pin, the newest takes the main area
  and the other moves to the top of the participant strip, with a control to swap.
- The Sharer, a host or a co-host can stop it. It also stops when the Sharer
  leaves the call or the call ends. A Sharer's reconnect within the existing
  grace window does not stop it.
- Starting and stopping is announced as a Meet notification, like a screen share.

### Access

- The Call Grant gives every admitted participant the role the Sharer chose:
  View (Read) or Edit, never above the Sharer's own role. Waiting, removed or
  banned participants receive none. Guests see the document but do not edit it,
  whatever the role: the content layer takes edits only from signed-in people,
  in every product, and letting guests write is a change to that layer of its
  own, not to Meet.
- The Call Grant is an ordinary Drive share link on the document, which Meet
  mints, rotates and revokes as the Sharer through `suite.drive`'s
  `create_link`, `rotate_link` and `revoke_link`. Drive's access rules are
  unchanged: a link only adds access, a participant keeps any higher role of
  their own, their own explicit deny still wins, and a trashed document is not
  reached. The link shows in the document's share dialog and activity like any
  other.
- Meet keeps the token on the server and sends it only to admitted
  participants, who present it as a Drive link. It is a bearer token, not bound
  to the participant.
- Stopping or replacing the share, the call ending, or the Sharer leaving
  revokes the link from the server. Banning a guest rotates it, and the others
  receive the new token; if Meet can't rotate it, because the Sharer has lost
  Manage, the share ends instead, and the link is left to its expiry. A guest is
  handed a link only while the room and the workspace allow guests. Drive
  announces each change, the
  document's live rooms move, and anyone relying only on the link drops out at
  once with their unsent edits kept on their device.
- The link expires four hours after the share starts, Meet's maximum Recording
  Session length, so it ends even if Meet cannot revoke it, for example when the
  Sharer has since lost Manage. A role change mints the new link with the same
  expiry, and past it Meet hands out no token.
- A role change first revokes the old link. If it can't, the role stays as it
  was and the Sharer is asked to stop and share again, so Meet never loses
  hold of a link it can no longer revoke.
- Reloading the Sharer's tab keeps the share: the reload is a reconnect inside
  the keep-alive lapse, and the reloaded tab keeps it alive at once.
- Only a Sharer with Manage creates a Call Grant. A Sharer with Edit but not
  Manage, or any Sharer while workspace public links are off, may still share:
  participants who already have access see the document and the rest see "Ask
  <owner> for access". A Sharer below Edit cannot share the document.
- End-to-end encrypted rooms may share content, but the stage tile states that
  the document is not end-to-end encrypted, as the media-backend pin does today.

### On the stage

- The Content Share appears as a tile in place of a participant tile and auto-pins
  like a screen share, with the standard sidebar. Unpinning, pinning and the
  layout settings treat it like a screen-share tile.
- The tile mounts the product's focused surface:
  - Writer: the document body, with live carets, comments in the margin and the
    formatting toolbar when editing.
  - Sheets: the grid, formula bar and sheet tabs.
  - Slides: the current slide filling the tile, with the slide strip and editing
    tools only when editing. The Sharer's controls include next/previous.
  - Draw: the whiteboard canvas with the drawing toolbar, other people's
    pointers and selections in their colours.
- Each tile has an "Open in <product>" action that opens the full document in a
  new tab, and a Follow toggle. Follow is on by default and turns off when the
  participant navigates independently; "Follow <name>" turns it back on. What
  Follow tracks is the product's own position: Writer the Sharer's caret, Sheets
  their sheet, Slides their slide, and Draw their view (the centre of their
  canvas and their zoom). Panning or zooming the whiteboard turns Follow off.
- Participant presence (carets, selections, cursors) uses the participant's
  Meet name and avatar colour.
- While a Content Share is on the stage the call is in focus mode: the Meet
  header and toolbar hide after three seconds, whatever the auto-hide setting,
  and working in the document does not bring them back. They come back when the
  pointer reaches the top or bottom edge of the window, when keyboard focus
  enters them, or on a Meet shortcut, and stay while the pointer or focus is on
  them. When the share ends they return to the person's own setting.
- "Focus on the document" in the tile's header hides the participant strip and
  any other pinned tile, so the document fills the call area; with the header
  and toolbar hidden, it fills the window. "Show participants" brings them back,
  and a new or ended share always starts with them shown. Audio keeps playing.

### Recording and captions

- In v1 a Recording Artifact shows a card "<name> is sharing <title>" where the
  tile would be. The recorder receives no document access. Suite tells Flock
  the card, and Flock's recorder shows it
  ([ADR 0018](../../suite/meet/docs/adr/0018-show-a-content-share-card-to-the-recorder.md)).
- Captions and reactions overlay the Content Share tile as they overlay a screen
  share.

### Draw becomes multiplayer

- Drawings move onto the content layer: a Drawing's body is a Yjs document
  logged through `suite.content`, like Writer, Sheets and Slides. Snapshot saves
  and conflict-recovery copies give way to live sync. Existing drawings convert
  in the background or on first open, and show read only until then. Pictures
  become Drive files below the drawing. See `suite/draw/CONTEXT.md`.
- The Draw app outside Meet gains the same live editing and presence.

## Constraints

- Meet does not render product internals. A `DocumentTypeDefinition` marked
  `focusable` has a document surface that also renders as a Focused surface when
  given `focused`; Meet mounts it with a `DocumentSession` opened through the
  Call Grant and reads the definitions through `DOCUMENT_TYPES_KEY`.
- Content Share state is owned by Suite, not the media backend, so it works on
  both media backends from ADR 0016
  ([ADR 0017](../../suite/meet/docs/adr/0017-own-content-share-in-suite.md)).
  Suite publishes `meeting:content_share`, without the token, to members and
  admitted guests; an admitted participant asks `contentShares.current` for the
  share and its token on join and after each event.
- The Sharer's browser keeps the share alive every 30 seconds; Suite ends a share
  not kept alive for 90 seconds, which covers the Sharer leaving and the call
  ending.
- The Follow position travels in each product's own presence cursor through the
  content layer, not through Meet signalling: Slides adds the shown slide to it;
  Sheets and Writer follow the selection and caret they already share. Only
  editors publish presence, and the Sharer always can edit.
- A Focused surface has no route-leave guards. On unmount (leaving the call or
  stopping the share) the collab room sends unsent edits, and the surface keeps a
  recovery copy of work that is not saved. Hidden tiles stay mounted, as Call
  layout requires.
- Phone layout: the tile fills the stage; editing tools collapse to the product's
  phone toolbar.
- Keyboard: the last place a participant pointed or focused decides the owner.
  After working inside the Content Share tile the product's shortcuts apply and
  Meet's microphone, camera and push-to-talk shortcuts stand down; after working
  anywhere else Meet's apply and the product's do not. Meet claims Space only
  while push-to-talk is on. Microphone and camera remain on the toolbar.

## Decisions

- When the Sharer leaves for good, the share ends; it does not pass to a host or
  co-host. The Call Grant is the Sharer's, minted from their Manage on the
  document, so nobody else can keep it standing on their behalf. A host who
  wants to go on can share the document again with their own access.
- Sharing a file into a call grants signed-in call members lasting per-user Drive
  access at the chosen role (View or Edit), without downgrading higher existing
  access or overriding an explicit deny. Stopping revokes only the temporary
  guest Call Grant link; signed-in members keep their Drive access and the
  Sharer can manage or revoke individual grants through Drive.

## Slices

1. **Focused surface contract.** Add `focusable` to `DocumentTypeDefinition`
   and a `focused` prop to the Writer, Sheets and Slides surfaces: no Drive
   header or file actions, no route-leave guards, a recovery copy kept on unmount
   for unsaved work. No Meet changes.
2. **Call Grant.** `suite.drive` exposes its existing share-link workflows to a
   producer: `create_link`, `rotate_link` and `revoke_link`, run as the session
   user and needing Manage. No change to Drive's access rules. Meet uses them in
   slice 3.
3. **Share lifecycle.** `suite.meet.content_share` and the `Meet Content Share`
   row: start, replace, role change, stop, keep-alive and lapse, guest-ban
   rotation, realtime event, and `contentShares.*` routes (ADR 0017).
4. **Stage tile.** Picker, Present menu entry, tile in `MeetingLayout` with pin
   and layout behaviour, Open in product, notifications.
5. **Follow.** A focused surface takes `follow` (a user id) and emits
   `update:follow` with `null` when the participant moves on their own; the tile
   follows the Sharer by default and offers "Follow <name>" again.
6. **Recording card.** Suite tells Flock the share's title, Sharer name and
   kind, and its recorder pins a card (ADR 0018).
7. **Draw on the content layer.** Yjs schema, editor spec, conversion of
   existing drawings, presence; then the Draw focused surface in Meet.

Slices 1–4 deliver a usable share for Writer, Sheets and Slides. Slice 7 lands
first on its own branch (Draw on the content layer); this branch builds on it
and adds Draw's focused surface and Follow.

## Verification

- Behavioral tests through each module interface: the Call Grant (mint, rotate,
  revoke, Manage required, revoke of a gone link answers False), share lifecycle
  (single share, replace, stop on leave/end, reconnect grace), and the stage
  layout's pinning with a Content Share tile.
- An end-to-end test with a signed-in host and a guest
  (`e2e/meet/specs/content-share.spec.ts`): share a new Writer document with
  Edit, type as the host, see it live as the guest, who cannot edit, stop, and
  confirm the guest's link no longer reads the document.
- Draw conversion tested against existing drawing fixtures before any
  production drawing is converted.
