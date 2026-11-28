"""Message and submission wire shapes."""

from typing import Literal, NotRequired, TypedDict

from suite.mail.http.shapes import Flag


class Recipient(TypedDict):
    type: Literal["To", "Cc", "Bcc"]
    email: str
    display_name: str | None


class RecipientInput(TypedDict):
    email: str
    display_name: NotRequired[str | None]


class ReplyAddress(TypedDict):
    email: str
    display_name: str | None


class MailboxRef(TypedDict):
    mailbox: str
    mailbox_id: str
    mailbox_name: str | None


class Attachment(TypedDict):
    filename: str | None
    type: str
    size: int
    blob_id: str
    disposition: str | None
    cid: str | None
    url: str | None
    part_id: NotRequired[str | None]
    charset: NotRequired[str | None]
    language: NotRequired[str | None]
    location: NotRequired[str | None]


class Copy(TypedDict):
    name: str
    id: str
    thread_id: str
    from_name: str | None
    from_email: str
    received_at: str
    mailboxes: list[MailboxRef]
    seen: Flag
    junk: Flag
    flagged: Flag
    draft: Flag
    # From a sender nobody has allowed or denied yet: the mail waits in the Inbox, marked new.
    unscreened: NotRequired[Flag]


class Reaction(TypedDict):
    emoji: str
    from_name: str | None
    from_email: str | None


class Message(Copy):
    message_id: str | None
    in_reply_to: str | None
    # The folders it is pinned in, by id (see suite.mail.pins).
    pinned_in: NotRequired[list[str]]
    # What this mail reacts with, when it is a reaction left standing as a message because its target
    # isn't here. A reaction whose target is here shows under the target's `reactions` instead.
    reacts_with: list[str]
    reactions: NotRequired[list[Reaction]]
    subject: str | None
    # 0 for a skeleton: read without content, as a list reads every message but the ones it shows
    # (see suite.mail.conversations), so none of the fields below it are there.
    has_body: Flag
    mailing_list: NotRequired[Flag]
    # Why this message can't be reacted to, in words for the reader.
    cannot_react: NotRequired[str | None]
    html_body: NotRequired[str | None]
    text_body: NotRequired[str | None]
    preview: NotRequired[str]
    recipients: NotRequired[list[Recipient]]
    reply_to: NotRequired[list[ReplyAddress]]
    attachments: NotRequired[list[Attachment]]
    dsn_blob_id: NotRequired[str | None]
    duplicates: NotRequired[list[Copy]]
    user_image: NotRequired[str | None]


class MessageContent(TypedDict):
    """What a message says, which never changes: read once, kept by the browser for the session."""

    name: str
    id: str
    thread_id: str
    message_id: str | None
    in_reply_to: str | None
    from_name: str | None
    from_email: str
    subject: str | None
    received_at: str
    has_body: Flag
    # Its HTML was cut at an element's end to keep the answer small; `full` reads the rest.
    clipped: Flag
    reacts_with: list[str]
    mailing_list: Flag
    cannot_react: NotRequired[str | None]
    html_body: str | None
    text_body: str | None
    preview: str
    recipients: list[Recipient]
    reply_to: list[ReplyAddress]
    attachments: list[Attachment]
    dsn_blob_id: str | None
    user_image: NotRequired[str | None]


class CopyEntry(TypedDict):
    """A copy of a message in a conversation's index: what changes on it, and where it is filed."""

    id: str
    received_at: str
    seen: Flag
    draft: Flag
    flagged: Flag
    junk: Flag
    mailbox_ids: list[str]


class IndexEntry(CopyEntry):
    """A message of a conversation as its view lists it, oldest first, with every copy of it."""

    unscreened: Flag
    pinned_in: NotRequired[list[str]]
    reactions: NotRequired[list[Reaction]]
    duplicates: NotRequired[list[CopyEntry]]


class OpenedConversation(TypedDict):
    """A conversation as a view opens it: the index of what it shows, and the open messages' content."""

    thread_id: str
    subject: str | None
    index: list[IndexEntry]
    messages: list[MessageContent]


class AccountTag(TypedDict, total=False):
    account: str
    account_name: str
    view_mailbox: str
    inbox: str | None
    sent: str | None
    archive: str | None
    trash: str | None


class Participant(TypedDict):
    name: str
    email: str


class BeforeDraft(TypedDict):
    from_name: str | None
    from_email: str | None
    preview: str
    recipients: list[Recipient]


class Thread(Copy, AccountTag):
    # The message the folder's query listed the row by.
    match_id: NotRequired[str]
    # Listed here only by a reaction, so kept on the page for paging and left out of what is shown.
    reaction_only: NotRequired[Flag]
    # The senders of this thread's unscreened mail, in the order they first wrote.
    unscreened_senders: NotRequired[list[str]]
    # Held at the top of the folder it is listed from, which takes pins (see suite.mail.pins).
    pinned: NotRequired[Flag]
    # Back from waiting, and held near the top of the Inbox until removed (see suite.mail.reminders).
    returned: NotRequired[Flag]
    # Of the returned: your own mail nobody answered, back to chase.
    no_reply: NotRequired[Flag]
    # On the Snoozed list: when it comes back, a UTC `...Z` time.
    snoozed_until: NotRequired[str | None]
    # Of the returned, while its snooze is kept: when it was snoozed and came back, UTC `...Z` times.
    snoozed_at: NotRequired[str | None]
    returned_at: NotRequired[str | None]
    # On the Sent list: when you are reminded if nobody answers, a UTC `...Z` time.
    remind_at: NotRequired[str | None]
    subject: str | None
    preview: str
    recipients: list[Recipient]
    attachments: list[Attachment]
    user_image: NotRequired[str | None]
    # What the row says of its messages (see suite.mail.row_summary).
    participants: list[Participant]
    participant_count: int
    message_count: int
    latest_received_at: str | None
    lone_sender: str | None
    filed_in: list[MailboxRef]
    folder_ids: list[str]
    sole_folder_ids: list[str]
    holds_received: Flag
    can_archive: Flag
    can_unarchive: Flag
    draft_ids: list[str]
    # Of a row led by a draft: what it says once the draft is discarded, from the message before.
    before_draft: NotRequired[BeforeDraft | None]
    # In Drafts, the row's newest draft in full: it opens its composer from the list.
    draft_message: NotRequired[Message | None]


class ThreadPage(TypedDict):
    rows: list[Thread]
    mailbox: str
    has_more: bool
    # Where the next page starts (see get_threads), while there is one.
    next_cursor: str | None
    # The account's mail as this page saw it; a list read again only when it has moved on.
    query_state: str | None


class UnifiedThreadPage(TypedDict):
    rows: list[Thread]
    has_more: bool
    next_cursor: str | None
    # The accounts the server could not answer for: their mail is missing from the page.
    unavailable_accounts: NotRequired[list[str]]


class TabMail(TypedDict):
    received_at: str
    from_name: str | None
    from_email: str


class TabCount(TypedDict):
    category: Literal["primary", "updates", "forums", "promotions", "social"]
    unread_threads: int
    # The tab's newest conversations, newest first: a phone's card names who they are from, and a
    # desktop orders its tabs by them. None for Primary.
    newest: list[TabMail]


class SearchRow(Thread):
    # The conversation's newest message that matched, which the row describes and opens on.
    match_id: str
    # Its copies: what the row's actions reach (decision D4).
    match_copies: list[Copy]


class SearchPage(TypedDict):
    rows: list[SearchRow]
    total: int


SearchFilter = TypedDict(
    "SearchFilter",
    {
        "text": str,
        "from": str,
        "to": str,
        "cc": str,
        "bcc": str,
        "with": str,
        "subject": str,
        "body": str,
        "before": str,
        "after": str,
        "inMailbox": str,
        "inMailboxOtherThan": list[str],
        "hasAttachment": bool | str,
        "isRead": bool | str,
        "hasKeyword": str,
        "notKeyword": str,
        "someInThreadHaveKeyword": str,
        "minSize": int,
        "maxSize": int,
        "operator": str,
        "conditions": list["SearchFilter"],
        "all_accounts": str | bool,
    },
    total=False,
)


class DraftResult(TypedDict):
    name: str
    id: str | None
    status: str
    error: str | None
    thread_id: str | None
    submission_id: str | None
    send_at: str | None
    undo_send_period: int | None


Status = Literal["failed", "retrying", "queued", "scheduled", "cancelled", "sent", "delivered", "displayed"]


class DeliveryError(TypedDict):
    email: str | None
    reason: str


class RecipientState(TypedDict):
    email: str | None
    status: Status
    reason: str | None
    smtp_reply: str | None
    delivered: str | None
    displayed: str | None
    retries: int | None
    next_retry: str | None


class Submission(TypedDict):
    id: str
    email_id: str | None
    thread_id: str | None
    send_at: str | None
    undo_status: Literal["pending", "final", "canceled"] | None
    status: Status
    retries: int | None
    recipients_status: list[RecipientState]
    delivery_errors: list[DeliveryError]
    subject: str | None
    from_name: str | None
    from_email: str | None
    recipients: list[Recipient]
    email_deleted: bool


class SubmissionDetail(Submission):
    identity_email: str | None
    envelope_from: str | None
    envelope_recipients: list[str | None]
    priority: int
    next_retry: str | None
    dsn_count: int
    # The thread of the newest delivery report mailed back, for the page to open it.
    dsn_thread_id: str | None
    mdn_count: int


class SubmissionPage(TypedDict):
    rows: list[Submission]
    total: int
