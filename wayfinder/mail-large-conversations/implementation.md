# Mail large conversations: implementation

The plan is the Claude doc "Mail large conversations: implementation plan" (https://claude.ai/artifact/Xcou9m7AxrSd3JLNigBSjC). This file records what the code relies on from it, what stage 0 measured, and where the build departs from it. Code cites the sections below as `implementation.md §<section>`.

## Decisions

- **Two reads.** The list carries summaries; a conversation's contents come from `open_conversation` (an index of every message the view shows and the content of the open ones) and `read_messages` (content of at most 50 messages). Content never changes in JMAP, so the browser keeps it per message for the session and the server caches it for good.
- **D2, unread floods.** At most 30 messages open by today's rule (seen mail between the first seen and the newest two folds once there are four of it). Above 30, the first message, the newest 20, the drafts and a search's match stay open; the rest folds into one row, "N more messages", which opens 25 at a time: the messages just before those already shown, from the newest back towards the first. They come out of the fold once their bodies are read, so none shows empty first; a body that fails comes out saying so, with Try again. `suite/mail/conversations.py:open_ids` and `frontend/src/apps/mail/utils/threadFolding.ts` run the same rule. "Seen" is any copy seen (`isMailSeen`), for both (B29).
- **D3, Print all.** Built in the browser, where message HTML is sanitized. Up to 500 messages print in full; above that a dialog offers the newest 500, the oldest 500, or a date range of up to 500, and the header says which ("Messages 2,501–3,000 of 3,000").
- **D4, search.** Actions on a search result reach the matched message only.
- **D5, server actions.** Once rows stop carrying every message's id, conversation actions name thread ids and the server expands them.
- **Clipping.** HTML over 100 KB is cut at an element's end (`clipped: 1`); "View entire message", a reply, a forward and a print read it whole.

## Stage 0: server checks (Stalwart 0.16.27)

Read-only checks against the production server on 2026-11-28, plus one keyword toggle and two imported messages in a throwaway account, all reverted. `suite/mail/tests/test_stalwart_conversation_reads.py` repeats the checks a test can make against the dev Stalwart.

| Check | Result |
| --- | --- |
| Limits | `maxObjectsInGet` 498, `maxObjectsInSet` 500, `maxCallsInRequest` 16, `maxSizeRequest` 10 MB |
| Anchored `Email/query` with `collapseThreads` | Correct: the window after `anchor` with `anchorOffset: 1` equals the positional window |
| `Thread.emailIds` order | Oldest first by `receivedAt` |
| `maxBodyValueBytes` | Cuts the value and sets `isTruncated` |
| Back-referenced `/get` over `maxObjectsInGet` | That call alone fails with `requestTooLarge`; the rest of the request is answered |
| Calls for several accounts in one request | Answered, one response per call |
| `Email/queryChanges` with `collapseThreads` | Answers for every filter and sort the lists use (never `cannotCalculateChanges`), but the answers are wrong: a keyword change reports the changed email as removed whether or not it was a row; a thread gaining a starred message is not added to Starred; a new conversation was reported at index 2 of a newest-first list it heads; a reply that moved a conversation to the top was not reported at all |
| Cost per message of `Email/get` | About 1 ms for indexed properties (`keywords`, `mailboxIds`, `from`, `subject`, `size`, `preview`, `header:*`); about 55 ms for any body-structure property (`textBody`, `attachments`, `bodyStructure`, `bodyValues`), which make Stalwart parse the message |
| Skeleton size | About 440 B a message without body parts, 950 B with them |

## Stage 0: measurements

The affected account (`long-thread@frappe.io`): Inbox of 2 conversations holding 2,503 and 729 messages; Trash of one conversation of 5,367. Bodies are GitHub notifications, median 168 KB.

| Read | Before | After stages 1–2 | After stage 4 |
| --- | --- | --- | --- |
| `get_threads`, Inbox, 50 rows, cold | Did not finish in 15 minutes | 6.2 s, 6 JMAP requests, 1.5 MB from JMAP | 7.9 s, 5 requests |
| `get_threads`, Inbox, warm | — | 4.9 s, 2 requests, 1.5 MB | 5.2 s, 2 requests; 1.15 s once long conversations are kept |
| The Inbox list's answer | — | 1.8 MB | 3.5 KB; each row 1.7 KB, the 2,503-message one too |
| `get_threads`, Trash (5,367 messages), warm | — | 7.3 s, 2 requests, 2.4 MB | — |
| Open the 2,503-message conversation, cold / warm | — | 3.7 s, 3 requests / 3.5 s, 2 requests; 384 KB answer | 0.86 s / 0.11 s, once kept |

The list read is bounded by its JMAP calls. Once the long conversations are kept, 1 s of the 1.15 s is Stalwart's `Email/query` sorted by `receivedAt` over the Inbox's 3,232 messages (unsorted it answers in 0.01 s); the rest is working out the rows. The two kept conversations take 52 KB in the store.

## Departures from the plan

- **Skeletons carry no body part.** The plan's skeleton read `textBody` and `attachments` with 256-byte text values, to tell reactions from replies. At 55 ms a message that made a 3,000-message conversation's list read take minutes. Skeletons now read only indexed properties plus `size`, and whether a message is a reaction is worked out once and cached (`Entity.EMAIL_REACTION`): only a reply of at most 16 KB can be one, its preview must open with an emoji, and only then is its structure read. A row's snippet (`Entity.EMAIL_PREVIEW`) is read once from what Stalwart indexes at delivery: `preview`, `to`, `cc` and `bcc`, at 0.09 s per 100 messages. Only a message with `hasAttachment` has its `attachments` read, for the row's chips, at about 24 ms each. Its full body, 25 KB and 60 ms, waits for the conversation to be opened: a window of 100 conversations never listed before took 6.3 s and 2.3 MB when its snippets came from full bodies, and 0.7 s now. The preview is Stalwart's rather than Suite's own; they differ mostly in spacing.
- **List changes don't use `Email/queryChanges`.** Its answers are wrong on 0.16.27 (above), so the plan's fallback is the only path. On a push, a poll or Refresh, the list reads its first window again (`refreshFirst` in `platform/server-state`) and merges it: rows it now holds leave the windows below, and a row of the old first window that it lacks stays if it sorts after the new window's end (pushed down) and goes if not (removed). A conversation removed below the first window stays until the list is read whole, as the plan's fallback allows. Writes still read every loaded window again.
- **`get_thread` is gone.** Its one caller, the conversation view, reads `open_conversation`.

## Stage 3: placement

- Lists page by cursor (`next_cursor`, the last row's matched message), so mail arriving between two pages repeats and skips no row. Every row carries its `match_id`.
- All Inboxes keeps an anchor per account and folder in its cursor and merges the windows by the order the accounts sort by (B3). Outside the Inbox, each account's list is read by date, without its pins, so what a page takes of it is always the start of its own order. Every account's window is read in one request (P12), and avatars are added only for the merged window.
- The open conversation is read again when its list is (B27): messages deleted elsewhere leave it, read state follows, and arrivals take their place by date.
- The 30-second poll of All Inboxes runs only while the socket is down (P8); refreshes asked while a read is out wait for it (already in place).

## Stage 4: rows and conversation actions

- `act_on_conversations` names conversations and the view; `suite/mail/conversation_actions.py` reads their messages (skeletons) and picks what each action reaches by the rules the browser applied: most reach every copy, starring the row's own message, unstarring every starred copy, deleting forever the copies in the folder it is done from, removing from a folder the copies in it and another, adding to one every copy but the drafts (your own mail never to the Inbox or Archive), discarding the drafts. The change goes through the workflow that owns it (filing, seen, star, pin, snooze, folders, delete).
- A search names the messages it found by `ids` (D4), and its actions go through the same endpoint. Junk and Not junk screen the senders of the received mail they change (`screen_action`).
- Every action keeps each reached message's folders and keywords in Redis for 10 minutes; `undo_conversation_action` writes them back whole, takes back the screening, and has an unsnoozed conversation wait again for its time. An action refused part way puts back what it had changed. Departure: the change itself goes through the existing workflows, which don't carry `ifInState`, rather than one guarded batch of `Email/set` calls.
- Rows carry no messages. `suite/mail/row_summary.py` works out what the browser read off them: `participants` (ten, first-writer order) and `participant_count`, `message_count`, `latest_received_at`, `lone_sender` (what stacks), `filed_in` (what the folder chips are chosen from), `folder_ids` and `sole_folder_ids` (the Folders menu), `holds_received`, `can_archive`, `can_unarchive` and `draft_ids`. A Drafts row carries its newest draft whole (`draft_message`), a search row its match's copies (`match_copies`), and a row led by a draft what it reads as once the draft is discarded (`before_draft`).
- The browser's actions, in a folder's list, in All Inboxes and from a row, send `conversations.act` and undo by its token (`utils/conversationActs.ts`); a conversation opened from a link goes by its thread id, which fixes B25 for good. `policy.ts` patches rows by thread id: read, starred and pinned on the click, gone from the list the action leaves. B26 and B30 went with the client-side id expansion.
- An action that reaches more than 200 messages runs as a job (`BACKGROUND_OVER` in `suite/mail/conversation_actions.py`, repeated in `frontend/src/apps/mail/utils/index.ts`). A star reaches the row's own message alone and a search's action its matches, so neither is judged long from the rows. A running action is told apart by other requests, so the server reads it from Redis, never from what the request read before. In the browser `actOnConversations` resolves when the change is made, waiting for the job when there is one; a job stopped meanwhile resolves as an action that reached nothing, with nothing to undo. The messages the rows hold are counted before the action is sent, since it may take the conversation off the list first, and let a long action show its progress from the start.
- A Run (`utils/runningActs.ts`) is the browser's view of one job: how far it is, and how to stop it. A toast raised in the same task as the action claims its runs, to show their progress; a run no toast claimed in its own task goes to the toast raised last, while that task lasts, because an Undo starts its job a few promise steps after its toast is up. A toast that says an action is done while it is not gives way, past a second and a half, to one that says how far it is, and its Undo stops the action first; an action the rows say is long opens on its progress at once, not on a success that isn't. Only an archive outside the Inbox says what it did from the answer.
- A running action is remembered in the tab (`sessionStorage`), so that a reload keeps its rows off the list and its toast up until it ends: the toast says how far the action is from the start and, once it is done, offers its Undo. It is picked up once a page, the actions a page starts being its own. When storage refuses, a reload forgets the action, as it did before.
- An action on long conversations changes nothing on the page while it runs (`actLong`): the rows stay where they are, locked, saying how far the job is instead of their preview, and the lists and the open conversation read themselves again once it ends. So does its Undo, which locks what the finished job acted on while it puts it back. The conversations a job this tab started is changing are locked at once, under a token of their own while the action is being sent and the job has none: reading the lists again for it would show the change half made, over the change the list already shows. So when a long action has locked every conversation it names, `policy.ts` neither patches the lists ahead of the server nor reads them again before the job ends. A locked row reads how far its job is every two seconds while it shows; a job no longer known has ended or stalled, and one that let go before a poll saw it end has ended all the same: the lists' next read says which and unlocks the row.
- A locked conversation shows as it is but can't be chosen, one by one, in a range or all at once, though a row already chosen can be let go of; it takes no action keys, while arrows still move past it; and the open conversation can only be read. Its actions show but can't be used: `components/LockedActions.vue` wraps them in a disabled fieldset, which disables every button inside it, whatever component draws it, and gives them frappe-ui Button's own disabled look, which follows its prop and not the fieldset (Mail's icons set their own colour in `styles.css`, so there they follow the button's). Once the job is done, the open conversation moves on, as a short action's does, once it has left the list; the list is taken as it stood before the conversations left it, when it has since been read again.
- The rows a job takes off a list stay off it until the job ends, whatever the list reads meanwhile, so a stale read can't show them for a moment: each list registers how to read itself again, which it does when a job ends.
- Conversations are kept between reads (`suite/mail/kept_threads.py`, `Entity.KEPT_THREAD`). Stalwart reads a message for about 0.8 ms whatever properties are asked (0.4 s for 490, skeletons or only `keywords` and `mailboxIds`), and `Thread/get` costs about 10 µs for every message of the account, whatever it is asked for (0.016 s in an account of 155 messages, 0.16 s in one of 15,800, 1 s for the 2,503-message conversation). So each list read spent 4 s reading the two long conversations again, and in a large account every list read and every opened conversation paid a `Thread/get`. Every conversation read is kept as its skeletons with the Email state they were read at; a list, opening it, or acting on it asks `Email/changes` since that state and reads the mail created and updated since, in the round trip that would have read it whole. Applying a change twice gives the same messages, so a kept conversation may hold changes past its state and concurrent reads need no lock. One whose changes can't be told (`cannotCalculateChanges`, more than `maxObjectsInGet`) is read again whole; a conversation under 100 messages already past 50 changes, where reading what changed costs more than a `Thread/get`. A conversation left without mail is let go, and so is one not read for 30 days: each is dated by the day it was last read, written at most once a day, and the daily message-cache job (`suite/mail/store/quota.py`) lets go of the unread. A list reads in two round trips, the page's conversations first. Departure from the module's rule that skeletons are never cached.
- In the 15,800-message account, warm: a 25-row Inbox list 0.43 s → 0.24 s, a 50-row one 0.61 s → 0.30 s (before the stage, 0.34 s and 0.39 s, rows carrying every message), opening a conversation 0.18 s → 0.02 s. 50 kept conversations take 19 KB.
- A list window's query answer is kept with the Email state it was asked at (`suite/mail/kept_queries.py`, the Redis cache, 10 minutes). Stalwart sorts the folder again for every `Email/query`: 1 s for the long-thread account's Inbox of 3,232 messages, 0.14 s for the 15,800-message account's, against 5 ms unsorted. An answer changes only with the account's mail, which moves its Email state, so a list read again asks the state first (8 ms) and the query only when the state has moved, in one more round trip. The state is asked before the query in the same request, so mail changing between the two moves the state past the kept one. Read again with nothing changed, the long-thread Inbox takes 0.15 s rather than 1.2 s, the 15,800-message account's 0.04 s rather than 0.28 s.
- A list's first window is sized to fill the view at three conversations a row, as stacks fold three or more into one, up to 100: a busy Inbox's 25 newest filled 622 px of a 622 px list, and read a second window on opening. Scrolling asks for the next window once fewer than four views of rows are below. A list whose rows are mostly one stack (an alert flood: 100 conversations, 6 rows) still reads more windows to fill its view.
- A folder's list waits for the account's mailboxes to name it: on an account switch, the URL's slug stood in for the id until they loaded, and the list was read for a folder named `inbox`, empty, then read again.
- Review fixes, after the branch was read end to end:
  - An action reaches what the view shows of each conversation (`visible_in_mailbox`, now in `suite/mail/row_summary.py` with the list's other view rules): outside Trash and Junk never their mail, inside them only their own. Reaching every message had archiving pull a deleted reply out of Trash and unjunk a junked one. A star goes on the row's own message, the newest written one, never a reaction the pane folds away; an unstar clears every star.
  - A search row reads as the message it found, its read and star state that message's, any copy counting: the message its actions reach (D4).
  - The next window asked from a message that no longer leads its conversation (`anchorNotFound`) answers `ListMoved`, and the list is read again as deep as it was loaded. All Inboxes merges the accounts' lists in their own order, by the date each query placed a row by, so a row dated by another message (B11) is neither repeated nor holds an account back; an account that can't be read keeps its place.
  - A query answer is never kept for a search of the mail's words: Stalwart indexes them after the mail arrives, leaving the Email state where it was.
  - A row's snippet is Stalwart's preview, and so is an opened message's: Suite no longer makes its own from the body, as a row changing under the pointer once its conversation was prefetched read as a glitch. Stalwart's preview runs an HTML message's blocks together ("Product updateWe shipped") until the server itself fixes it. A draft is never clipped: the composer saves and sends what it is given.
  - A row of a crowd names its first writer and its latest nine, which the row's "Ana … Raj, me" reads.
  - In the conversation view: a message brought out of the fold takes its recipients (Reply all, reply addresses); a read that fails or comes back empty says so, with Try again; "N new messages" goes by what was unread when the reader came to it; a search opens on its match; and the conversation read again after a row changes waits for the writes on their way. Print all draws remote images as the reader does, names Cc and Bcc on their own lines and the attachments, says when it can't load, and prints without the app's rail.
  - The sidebar lists an account's system folders whether or not they are subscribed, as the server does: a new shared account's folders start unsubscribed, its Inbox with them.
- Departures: a row that stays on its list after a move or an archive (Sent, Starred, a folder of yours) shows its new folder chips when the list is read again, not on the click: the browser can no longer work out each message's folders. A message removed from the open conversation counts out of its row at once; the row's preview and cast follow with the list read again. A star on one message from the open conversation reads the lists again to settle the row's star.

## Stage 6: cache

- `DataStore.update_many` reads and writes values in one write transaction; the seen, flag and screening patches use it (B13).
- A change made elsewhere patches the cached copy with the message's new keywords and folders (P1): each round of changes is one request (`Email/changes`, the created mail in full, the updated mail's keywords and folders), in rounds of at most `maxObjectsInGet` (B24). Mail moved back to the Inbox from Junk or Trash without a category is classified again on its next read; mail created and changed in one round stays cached (B18). An update whose state the server didn't return is dropped, as before.
- Cached messages name their folders as the folders are named now (B15).
- Values over 4 KB are stored compressed with `compression.zstd`, behind the byte `0xc1`, which no msgpack value begins with; values from before read as they did. 50 cached messages of a real Inbox took 3.95× less room (645,571 B packed, 163,355 B stored). The quota measures stored bytes.
- The quota's backfill reads each message's date without decoding its body (P7).

| Read | After stage 6 |
| --- | --- |
| `get_threads`, an ordinary Inbox of 1,420 conversations, 50 rows, cold / warm | 9.5 s, 7 requests / 0.59 s, 1 request, 28 KB |

## Stage 7: list and message read fixes

| Fix | What changed |
| --- | --- |
| B1 | An account the server can't answer for is skipped and logged in All Inboxes and the all-accounts search; the merged page names it in `unavailable_accounts`. `list_pages(isolate=True)` reads the other accounts' windows. |
| B4 | A page size outside 1 to 100 is refused with a ValidationError. |
| B5 | The Starred list looks Junk and Trash up without creating them (stage 3). |
| B6 | A search's total leaves out the conversations its read could not show. |
| B7 | List reads refuse a System Manager who does not own the account at the door, as message reads do, before any mail is read. |
| B8, P4 | A part without a content id has none; inline images are pointed at their downloads, and the preview read, in one parse of the HTML. |
| B11 | Each list read logs `misdated_rows`, the rows dated by another message than the one the query placed them by. The choice between dating by the matched message and keeping reactions and junk out of the sort waits on those numbers. |
| B12 | A message with no `receivedAt` is dated by `sentAt`; one with neither is dated now and never cached so. |

## Stage 8: cache and sync robustness

| Fix | What changed |
| --- | --- |
| B14 | Starting the sync over records a per-account epoch before the cache empties; a read begun before it caches nothing. |
| B16 | A read that ran longer than half of `_WRITTEN_KEEP` caches nothing: a change made at its start may be forgotten by its end. |
| B17 | The fetch lock is per account, whoever asks, and the sync state moves on only from the state its round read from (compare and set in one LMDB transaction). |
| B19 | A full map grows from the environment's own size, not the store's starting one, so it can pass 8 GiB. Reproduced with a 1 MiB map grown by a second store. |
| B20 | A map is resized only while this process holds no transaction on it, and one resized by another process is taken up on `MapResizedError`. |
| B21 | A message past the store's size is left out of its batch's write and served uncached. |
| B22 | Mail whose addresses failed to index stays cached and is owed to a background pass (`index_owed`); only when that can't be recorded is the index rebuilt. |
| B23 | A category that can't be written is tried on three reads, then given up on. |
| B24 | `hasMoreChanges` is a loop (stage 6). |
| B31 | A forked worker drops its parent's LMDB environments without touching them. |

## Stage 9: frontend

- B28: a search's actions reach the message it found, every copy of it, as D4 says; they reached the row's own id, its conversation's newest message. Comments corrected.
- B29: the fold counts a message read in any copy as read (stage 2).
- P10: an infinite query materializes its pages once per change to them, not on each read of `rows`, `hasNext` or `total`.
- P9: the mail lists build each row once per materialized row.
- Unsubscribe is offered only on an expanded message, so only messages drawn open are asked about: each once, at most `READ_LIMIT` at a time. The server refuses more. It asked about every message of the conversation, 5,367 in the long-thread account's Trash, and `List-Unsubscribe` isn't indexed.
- `useQuery` works out its input again on every change to what the input reads, at once (`flush: 'sync'`). A re-read gives every message its folders again, so an input that reads all of the messages' folders is worked out once per message, over all of them. Two did: unsubscribe's, and that of the undelivered mail (`sentSubmissions`). Both now go through a `watch` that runs once per update. A re-read in the unit test environment (jsdom, with the synchronous watch stood in for): 36.8 s before and 0.28 s now at 2,000 messages, 0.69 s at 5,367.

## Stage 5: Print all

- Print all and Ctrl+P (⌘P) open `account/:accountId/print/:threadID?view=<folder>` in a new window (`pages/PrintConversationView.vue`). It reads the conversation's index, leaves drafts out, reads every message whole 25 at a time with progress, and prints itself once every body's images are in or 10 s have passed. Printing one message still prints from a frame of its own (`utils/printMail.ts`).
- Past 500 messages it asks first: the newest 500 (the default), the oldest 500, or a range of dates holding 1 to 500; the printout's header says which, "Messages 2,501–3,000 of 3,000" (`utils/printSelection.ts`).
- Each body is cleaned as the reader cleans it, quoted trail trimmed, and drawn in a shadow root of its own (`components/PrintedBody.vue`): its styles, scripts and fixed boxes reach no other message or the page. Remote images are drawn as the reader draws them: by the account's Block Remote Images setting and whom it trusts (`utils/remoteImages.ts`).
- 500 messages print in 1.6 s in the unit test environment (jsdom); the test holds it under 5 s.

## Not done yet

The e2e mail flows and the UI-states capture have not been run: they need the demo site with its own Stalwart. The branch was driven by hand in headless Chromium on a dev site instead, on two throwaway group accounts and the long-thread account: lists, paging and read-ahead, opening and unfolding, star, archive and trash with Undo, read state, search, Print all, a reply sent between the two accounts, All Inboxes, and an account switch. Phone layouts were not driven. The Stalwart integration tests skip on a bench without Stalwart; the ones changed for stage 4 (send and receive, bounces, plain text, the inbound and outbound API, calendar invites) have not run.
