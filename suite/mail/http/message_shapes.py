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
    unscreened: NotRequired[Flag]


class Reaction(TypedDict):
    emoji: str
    from_name: str | None
    from_email: str | None


class Message(Copy):
    message_id: str | None
    in_reply_to: str | None
    pinned_in: NotRequired[list[str]]
    reacts_with: list[str]
    reactions: NotRequired[list[Reaction]]
    subject: str | None
    has_body: Flag
    mailing_list: NotRequired[Flag]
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


class Acting(TypedDict):
    token: str
    action: str
    mailbox: str | None
    state: Literal["running", "done", "failed", "undoing", "undone"]
    done: int
    total: int


class OpenedConversation(TypedDict):
    """A conversation as a view opens it: the index of what it shows, and the open messages' content."""

    thread_id: str
    subject: str | None
    acting: NotRequired[Acting | None]
    index: list[IndexEntry]
    first_time: NotRequired[list[str]]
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
    unread: bool
    first: bool


class BeforeDraft(TypedDict):
    from_name: str | None
    from_email: str | None
    preview: str
    recipients: list[Recipient]


class Thread(Copy, AccountTag):
    match_id: NotRequired[str]
    reaction_only: NotRequired[Flag]
    unscreened_senders: NotRequired[list[str]]
    pinned: NotRequired[Flag]
    returned: NotRequired[Flag]
    no_reply: NotRequired[Flag]
    snoozed_until: NotRequired[str | None]
    snoozed_at: NotRequired[str | None]
    returned_at: NotRequired[str | None]
    remind_at: NotRequired[str | None]
    subject: str | None
    preview: str
    recipients: list[Recipient]
    attachments: list[Attachment]
    user_image: NotRequired[str | None]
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
    acting: NotRequired[Acting | None]
    before_draft: NotRequired[BeforeDraft | None]
    draft_message: NotRequired[Message | None]


class ThreadPage(TypedDict):
    rows: list[Thread]
    mailbox: str
    has_more: bool
    next_cursor: str | None
    query_state: str | None


class UnifiedThreadPage(TypedDict):
    rows: list[Thread]
    has_more: bool
    next_cursor: str | None
    unavailable_accounts: NotRequired[list[str]]


class TabMail(TypedDict):
    received_at: str
    from_name: str | None
    from_email: str


class TabCount(TypedDict):
    category: Literal["primary", "updates", "forums", "promotions", "social"]
    unread_threads: int
    newest: list[TabMail]


class SearchRow(Thread):
    match_id: str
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


class RefusedRecipient(TypedDict):
    email: str
    smtp_reply: str
    suppressed: bool


class DraftResult(TypedDict):
    name: str
    id: str | None
    status: str
    error: str | None
    thread_id: str | None
    submission_id: str | None
    refused_recipients: list[RefusedRecipient]
    send_at: str | None
    undo_send_period: int | None
    sent_other_words: NotRequired[bool]


Status = Literal["failed", "retrying", "queued", "scheduled", "cancelled", "sent", "delivered", "displayed"]


class DeliveryError(TypedDict):
    email: str | None
    reason: str


class RecipientState(TypedDict):
    email: str | None
    status: Status
    reason: str | None
    smtp_reply: str | None
    suppressed: bool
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
    dsn_thread_id: str | None
    mdn_count: int


class SubmissionPage(TypedDict):
    rows: list[Submission]
    total: int


class ThreadRef(TypedDict):
    account: str
    thread_id: str
