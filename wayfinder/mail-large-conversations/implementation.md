# Mail large conversations: implementation

The plan is the Claude doc "Mail large conversations: implementation plan" (https://claude.ai/artifact/Xcou9m7AxrSd3JLNigBSjC). This file records what the code relies on from it, what stage 0 measured, and where the build departs from it. Code cites the sections below as `implementation.md §<section>`.

## Decisions

- **Two reads.** The list carries summaries; a conversation's contents come from `open_conversation` (an index of every message the view shows and the content of the open ones) and `read_messages` (content of at most 50 messages). Content never changes in JMAP, so the browser keeps it per message for the session and the server caches it for good.
- **D2, unread floods.** At most 30 messages open by today's rule (seen mail between the first seen and the newest two folds once there are four of it). Above 30, the first message, the newest 20, the drafts and a search's match stay open; the rest folds into one row, "N more messages · M unread", which opens 25 at a time, oldest first. `suite/mail/conversations.py:open_ids` and `frontend/src/apps/mail/utils/threadFolding.ts` run the same rule. "Seen" is any copy seen (`isMailSeen`), for both (B29).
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

| Read | Before | After stages 1–2 |
| --- | --- | --- |
| `get_threads`, Inbox, 50 rows, cold | Did not finish in 15 minutes | 6.2 s, 6 JMAP requests, 1.5 MB from JMAP |
| `get_threads`, Inbox, warm | — | 4.9 s, 2 requests, 1.5 MB |
| `get_threads`, Trash (5,367 messages), warm | — | 7.3 s, 2 requests, 2.4 MB |
| Open the 2,503-message conversation, cold / warm | — | 3.7 s, 3 requests / 3.5 s, 2 requests; 384 KB answer |

Until stage 4 the list's rows still carry a skeleton per message, so the list answer for the Inbox above is 1.8 MB.

## Departures from the plan

- **Skeletons carry no body part.** The plan's skeleton read `textBody` and `attachments` with 256-byte text values, to tell reactions from replies. At 55 ms a message that made a 3,000-message conversation's list read take minutes. Skeletons now read only indexed properties plus `size`, and whether a message is a reaction is worked out once and cached (`Entity.EMAIL_REACTION`): only a reply of at most 16 KB can be one, its preview must open with an emoji, and only then is its structure read. A row's attachments come with its snippet (`Entity.EMAIL_PREVIEW`), read from the latest message's full body.
- **List changes don't use `Email/queryChanges`.** Its answers are wrong on 0.16.27 (above), so the plan's fallback is the only path. On a push, a poll or Refresh, the list reads its first window again (`refreshFirst` in `platform/server-state`) and merges it: rows it now holds leave the windows below, and a row of the old first window that it lacks stays if it sorts after the new window's end (pushed down) and goes if not (removed). A conversation removed below the first window stays until the list is read whole, as the plan's fallback allows. Writes still read every loaded window again.
- **`get_thread` is gone.** Its one caller, the conversation view, reads `open_conversation`.

## Stage 3: placement

- Lists page by cursor (`next_cursor`, the last row's matched message), so mail arriving between two pages repeats and skips no row. Every row carries its `match_id`.
- All Inboxes keeps an anchor per account and folder in its cursor and merges the windows by the order the accounts sort by (B3). Outside the Inbox, each account's list is read by date, without its pins, so what a page takes of it is always the start of its own order. Every account's window is read in one request (P12), and avatars are added only for the merged window.
- The open conversation is read again when its list is (B27): messages deleted elsewhere leave it, read state follows, and arrivals take their place by date.
- The 30-second poll of All Inboxes runs only while the socket is down (P8); refreshes asked while a read is out wait for it (already in place).
