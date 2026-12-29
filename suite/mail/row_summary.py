"""What a list's row says about its conversation, worked out from the conversation's messages.

A row doesn't carry its messages (wayfinder/mail-large-conversations, stage 4): a conversation of
thousands made a row of megabytes. What the list shows of them is worked out here instead, by the
rules the browser applied to them: the people who wrote, first and latest, and whose mail is unread;
how many messages there are; whether one sender wrote them all, which is what stacks a run of rows;
where the mail is filed; and what Archive and Unarchive would do.

`messages` is the conversation as the row's view shows it, oldest first, each message's other copies
under `duplicates` (see collapse_duplicate_copies) and its reactions folded onto it.
"""

from typing import TypedDict

from suite.mail.utils.reaction import read_reactions

MAX_PARTICIPANTS = 10


class Participant(TypedDict):
    name: str
    email: str
    unread: bool
    first: bool


class Writer(TypedDict):
    name: str
    email: str
    unread: bool
    last: int


def copies_of(message: dict) -> list[dict]:
    """A message and its other copies: what an action on it reaches."""

    return [message, *message.get("duplicates", [])]


def writers_of(messages: list[dict]) -> list[Writer]:
    """Everyone who wrote, in the order they first wrote, by name and address (utils/participants.ts),
    with where they last wrote and whether any of their mail is unread.

    A relay sends every writer through one address with the person in the name, so both make the
    key. A message with no name joins whoever else wrote from its address, and lends its place to the
    first name that follows from it.
    """

    writers: list[Writer] = []
    by_key: dict[str, Writer] = {}
    for position, message in enumerate(messages):
        email = (message.get("from_email") or "").strip()
        if not email:
            continue
        address, name = email.lower(), (message.get("from_name") or "").strip()
        key = f"{address}|{name.lower()}"
        writer = by_key.get(key) or next(
            (w for w in writers if w["email"].lower() == address and not (name and w["name"])), None
        )
        if writer is None:
            writer = Writer(name=name, email=email, unread=False, last=position)
            writers.append(writer)
        elif name and not writer["name"]:
            writer["name"] = name
        by_key[key] = writer
        writer["last"] = position
        writer["unread"] = writer["unread"] or not (message.get("seen") or message.get("draft"))
    return writers


def participants_of(writers: list[Writer]) -> list[Participant]:
    """Everyone who wrote, each once, in the order they last wrote, so the newest message's sender comes
    last; `first` marks who started the conversation, whom the row names first (utils/participants.ts)."""

    order = sorted(writers, key=lambda writer: writer["last"])
    return [
        Participant(name=w["name"], email=w["email"], unread=w["unread"], first=w is writers[0])
        for w in order
    ]


def lone_sender_of(messages: list[dict], row: dict) -> str | None:
    """The one sender, `name|address` lowercased, of a conversation only they wrote in; else None.

    What stacks a run of rows (utils/threadStacks.ts). A blank name is no name: a bot that fills it
    on some messages and not others is still one sender.
    """

    emails = {(m.get("from_email") or "").strip().lower() for m in messages} - {""}
    names = {(m.get("from_name") or "").strip().lower() for m in messages} - {""}
    if len(emails) > 1 or len(names) > 1:
        return None
    email = next(iter(emails), None) or (row.get("from_email") or "").strip().lower()
    if not email:
        return None
    name = next(iter(names), None) or (row.get("from_name") or "").strip().lower()
    return f"{name}|{email}"


def folder_ids_of(message: dict) -> list[str]:
    return [mailbox["mailbox_id"] for mailbox in message["mailboxes"]]


def is_received(message: dict, sent: str | None) -> bool:
    """Mail you received: not a draft, and not filed in Sent (suite.mail.filing)."""

    return not message.get("draft") and sent not in folder_ids_of(message)


def can_archive(messages: list[dict], roles: dict[str, str]) -> bool:
    """Whether Archive would still do something: some received mail is outside Archive, or anything
    is still in the Inbox (utils/receivedMail.ts)."""

    inbox, archive, sent = roles.get("inbox"), roles.get("archive"), roles.get("sent")
    for message in messages:
        if message.get("draft"):
            continue
        ids = folder_ids_of(message)
        if inbox in ids or (is_received(message, sent) and archive not in ids):
            return True
    return False


def can_unarchive(messages: list[dict], roles: dict[str, str]) -> bool:
    """Whether Unarchive would do something: some of the mail is in Archive and Archive would not."""

    archive = roles.get("archive")
    return not can_archive(messages, roles) and any(
        not message.get("draft") and archive in folder_ids_of(message) for message in messages
    )


def described_folders(messages: list[dict], sent: str | None) -> list[dict]:
    """The folders the mail you received is in, or for a conversation of only your own mail, the
    folders your mail is in: what the row's folder chips are chosen from."""

    received = [m for m in messages if is_received(m, sent)]
    described = received or [m for m in messages if not m.get("draft")]
    folders: dict[str, dict] = {}
    for message in described:
        for folder in message["mailboxes"]:
            folders.setdefault(folder["mailbox_id"], folder)
    return list(folders.values())


def named_on_row(participants: list[Participant]) -> list[Participant]:
    """The participants a row can name: who started the conversation and the latest to write, as it
    names them ("Ana … Raj, me"), at most `MAX_PARTICIPANTS`."""

    if len(participants) <= MAX_PARTICIPANTS:
        return participants
    others = [p for p in participants if not p["first"]]
    kept = {id(p) for p in others[-(MAX_PARTICIPANTS - 1) :]}
    return [p for p in participants if p["first"] or id(p) in kept]


def summary_of(messages: list[dict], row: dict, roles: dict[str, str]) -> dict:
    """The row's fields that stand for its messages."""

    copies = [copy for message in messages for copy in copies_of(message)]
    writers = writers_of(messages)
    sent = roles.get("sent")
    return {
        "participants": named_on_row(participants_of(writers)),
        "participant_count": len(writers),
        "message_count": len(messages),
        "latest_received_at": max((m["received_at"] for m in messages if m.get("received_at")), default=None),
        "lone_sender": lone_sender_of(messages, row),
        "filed_in": described_folders(messages, sent),
        "folder_ids": list(dict.fromkeys(id for copy in copies for id in folder_ids_of(copy))),
        "sole_folder_ids": list(
            dict.fromkeys(folder_ids_of(copy)[0] for copy in copies if len(copy["mailboxes"]) == 1)
        ),
        "holds_received": int(any(is_received(message, sent) for message in messages)),
        "can_archive": int(can_archive(messages, roles)),
        "can_unarchive": int(can_unarchive(messages, roles)),
        "draft_ids": [message["id"] for message in messages if message.get("draft")],
    }


def match_copies_of(messages: list[dict], match_id: str | None) -> list[dict]:
    """The copies of the message a search found: what its actions reach (decision D4)."""

    for message in messages:
        copies = copies_of(message)
        if any(copy["id"] == match_id for copy in copies):
            return copies
    return []


def in_mailbox_view(message: dict, mailbox: str) -> bool:
    return any(mb["mailbox_id"] == mailbox for mb in message["mailboxes"])


def visible_in_mailbox(
    messages: list[dict], mailbox: str | None, trash: str | None, junk: str | None
) -> list[dict]:
    """The thread's messages a mailbox view is allowed to show, oldest to newest.

    Mirrors the thread pane's `filterRelevantMails`: junked and trashed messages appear only in their
    own folders. The summary row is derived from this rather than from the whole conversation so that
    it describes the thread the way opening it would — a spam reply was adding a stranger to a row's
    participants, raising its message count, and lending it its preview and date, all for a message
    the pane then refused to render.

    Junk shows the mail in the Junk folder as well as the mail marked junk: another mail client, or
    a filter, files mail there without marking it, and Junk listed such a thread by its folder while
    the pane, which went by the mark, had nothing to open.

    Falls back to the whole conversation rather than to nothing, so a thread is never a blank row.
    The pane has no such fallback, so the two differ where it applies: outside Trash and Junk, for
    a thread whose mail is all marked junk or in Trash.
    """

    def is_trashed(message: dict) -> bool:
        return any(mb["mailbox_id"] == trash for mb in message["mailboxes"])

    if trash and mailbox == trash:
        return [m for m in messages if is_trashed(m)] or messages

    if junk and mailbox == junk:
        return [m for m in messages if m.get("junk") or in_mailbox_view(m, junk)] or messages

    return [m for m in messages if not is_trashed(m) and not m.get("junk")] or messages


def written_messages(messages: list[dict]) -> list[dict]:
    """The conversation without the reactions that fold onto a message in it (see collapse_reactions).

    A reaction whose target isn't in the list is left in, to be read as the message it then is. So
    the result is never empty for a conversation that isn't.
    """

    targets = {m.get("message_id") for m in messages if not read_reactions(m)}
    return [m for m in messages if not (read_reactions(m) and m.get("in_reply_to") in targets)]
