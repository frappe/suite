"""Contracts for message, thread, screener and scheduled delivery operations."""

from collections.abc import Callable
from typing import Literal, NotRequired, TypedDict

import frappe

from suite.composition.http import Route, RouteKind
from suite.mail.api import mail, scheduled
from suite.mail.doctype.mail_message.mail_message import bulk_delete as delete_messages
from suite.mail.http.message_shapes import (
    Attachment,
    DraftResult,
    MessageContent,
    OpenedConversation,
    RecipientInput,
    SearchFilter,
    SearchPage,
    SubmissionDetail,
    SubmissionPage,
    TabCount,
    ThreadPage,
    UnifiedThreadPage,
)
from suite.mail.http.shapes import AccountInput


class ThreadInput(AccountInput):
    thread_id: str


class OpenInput(ThreadInput):
    # The folder it is opened from, or "search"; and for a search, the message it was found by.
    view: NotRequired[str | None]
    match: NotRequired[str | None]
    # False to leave out the content of the messages it opens on, for a conversation read again.
    contents: NotRequired[bool]


class ReadInput(AccountInput):
    ids: list[str]
    # The whole of each body, not cut to the size the view first shows.
    full: NotRequired[bool]


class Window(TypedDict):
    limit: int
    start: NotRequired[int]
    # A page after the first: the `next_cursor` the one before it answered.
    cursor: NotRequired[str]
    filter_by: NotRequired[str | None]
    category: NotRequired[str | None]


class ThreadsInput(AccountInput, Window):
    mailbox: str


class UnifiedThreadsInput(Window):
    folder: str


class TabCountsInput(AccountInput):
    mailbox: str


class UnifiedTabCountsInput(TypedDict):
    folder: str


class ClearListInput(TypedDict):
    action: Literal["read", "archive", "trash"]
    # An account's mailbox, or a folder across every account.
    account: NotRequired[str | None]
    mailbox: NotRequired[str | None]
    folder: NotRequired[str | None]
    category: NotRequired[str | None]
    # The list's filter: only what it shows is cleared.
    filter_by: NotRequired[str | None]


class SearchInput(AccountInput):
    filter: NotRequired[SearchFilter | None]
    limit: NotRequired[int]
    start: NotRequired[int]
    all_accounts: NotRequired[bool]


class IdInput(AccountInput):
    id: str


class ActInput(AccountInput):
    # The folder the conversations are listed in, or "starred".
    view: str
    thread_ids: list[str]
    action: Literal[
        "read",
        "unread",
        "star",
        "unstar",
        "pin",
        "unpin",
        "archive",
        "unarchive",
        "move",
        "junk",
        "not_junk",
        "trash",
        "snooze",
        "unsnooze",
        "add_to_folder",
        "remove_from_folder",
        "delete",
        "discard",
    ]
    # The folder of a move, a pin or a folder change.
    mailbox: NotRequired[str | None]
    # In a search, the messages it found, which its actions reach instead (decision D4).
    ids: NotRequired[list[str]]
    # Screens the senders too, as Junk and Not junk do; Undo reverses it.
    screen_action: NotRequired[Literal["Spam", "Accepted"] | None]
    # The list the conversations leave, for the client to take their rows off at once.
    leaves: NotRequired[str | None]
    # When a snooze ends, a UTC `...Z` time.
    until: NotRequired[str | None]


class Acted(TypedDict):
    ids: list[str]
    undo: str | None
    left_inbox: bool


class UndoInput(TypedDict):
    token: str


class IdsInput(AccountInput):
    ids: list[str]


class NameInput(TypedDict):
    name: str


class NamesInput(TypedDict):
    names: list[str]


class SeenInput(IdsInput):
    seen: bool


class FlagInput(IdsInput):
    flagged: bool


class FlagResult(TypedDict):
    ids: list[str]
    flagged: bool


class PinInput(IdsInput):
    pinned: bool
    # The folder it is pinned from, the Inbox when left out (see suite.mail.pins).
    mailbox: NotRequired[str | None]


class PinResult(TypedDict):
    ids: list[str]
    pinned: bool


class SnoozeInput(IdsInput):
    until: str
    leaves: NotRequired[str | None]


class UnsnoozeInput(IdsInput):
    leaves: NotRequired[str | None]


class RemindInput(IdsInput):
    remind_at: str


class ThreadReminderInput(AccountInput):
    thread_id: str


class DismissReturnedInput(AccountInput):
    thread_ids: list[str]


class ReturnedMarks(TypedDict):
    # The messages that were marked, and those of them back unanswered.
    ids: list[str]
    no_reply_ids: list[str]


class RestoreReturnedInput(AccountInput):
    ids: list[str]
    no_reply_ids: list[str]


class ReminderResult(TypedDict):
    remind_at: str | None


class MoveInput(IdsInput):
    mailbox: str
    clear_junk: NotRequired[bool]


class ShownFolder(TypedDict):
    mailbox: str
    mailbox_id: str
    mailbox_name: str


class FileInput(IdsInput):
    action: Literal["archive", "unarchive", "move", "junk", "not_junk", "trash"]
    mailbox: NotRequired[str | None]
    screen_action: NotRequired[str | None]
    leaves: NotRequired[str | None]
    shows: NotRequired[dict[str, list[ShownFolder]] | None]


class UnsubscribeOption(TypedDict):
    one_click: str | None
    mailto: str | None
    link: str | None
    unsubscribed: bool


class UnsubscribeInput(AccountInput):
    id: str


class FiledResult(TypedDict):
    updated: list[str]
    left_inbox: bool


class Waited(TypedDict):
    until: str
    ids: list[str]


class UnsnoozedResult(FiledResult):
    waited: list[Waited]


class FolderInput(IdsInput):
    mailbox_id: str


class Membership(TypedDict):
    id: str
    mailbox_ids: list[str]
    junk: int


class ClearedMail(TypedDict):
    account: str
    ids: list[str]
    # Where each moved message was, for Undo to put it back.
    mails: NotRequired[list[Membership]]


class Cleared(TypedDict):
    cleared: list[ClearedMail]
    # Accounts that failed part way; what they cleared first is in `cleared`.
    failed: list[str]


class SetFoldersInput(AccountInput):
    mails: list[Membership]
    screen_action: NotRequired[str | None]


class SpamInput(IdsInput):
    spam: bool
    screen_action: NotRequired[str | None]


class EmptyInput(AccountInput):
    mailbox: str


class SendersInput(AccountInput):
    from_emails: list[str]


class AllowInput(SendersInput):
    destination: NotRequired[Literal["inbox", "archive", "trash"]]


class UndoScreenInput(SendersInput):
    ids: list[str]


class BlockInput(SendersInput):
    ids: NotRequired[list[str]]


class BlockResult(TypedDict):
    # How many more of the blocked senders' messages are in the Inbox.
    inbox: int


class DraftAttachment(TypedDict, total=False):
    filename: str
    # A site file just uploaded; null on an attachment the mail server holds as ``blob_id``.
    file_url: str | None
    blob_id: str
    type: str
    size: int | str
    disposition: str | None
    cid: str


class ComposeInput(AccountInput):
    from_email: str
    to: list[RecipientInput]
    cc: list[RecipientInput]
    bcc: list[RecipientInput]
    subject: str | None
    html_body: str | None
    from_name: NotRequired[str]
    attachments: NotRequired[list[DraftAttachment] | None]
    send_at: NotRequired[str | None]
    undo_send: NotRequired[bool]
    # Remind me then if nobody has answered: a UTC `...Z` time after the mail goes out.
    remind_at: NotRequired[str | None]


class CreateInput(ComposeInput):
    in_reply_to: NotRequired[str | None]
    in_reply_to_id: NotRequired[str | None]
    forwarded_from_id: NotRequired[str | None]
    save_as_draft: NotRequired[bool]


class UpdateInput(ComposeInput):
    id: str
    submit: NotRequired[bool]


class ReactInput(AccountInput):
    id: str
    emoji: str


class SubmissionsInput(AccountInput):
    undo_status: NotRequired[str | None]
    identity_id: NotRequired[str | None]
    email_id: NotRequired[str | None]
    thread_id: NotRequired[str | None]
    before: NotRequired[str | None]
    after: NotRequired[str | None]
    waiting_only: NotRequired[bool]
    start: NotRequired[int]
    page_length: NotRequired[int]


class RescheduleInput(IdInput):
    send_at: str


class IdResult(TypedDict):
    id: str | None


class RescheduleResult(IdResult):
    send_at: str


class SendResult(IdResult):
    thread_id: str | None


class MimeField(TypedDict):
    label: str
    value: str | None
    description: NotRequired[str]


MimeMessage = TypedDict(
    "MimeMessage",
    {
        "message": str,
        "message_id": MimeField,
        "created_at": MimeField,
        "subject": MimeField,
        "from": MimeField,
        "to": MimeField,
        "cc": MimeField,
        "bcc": MimeField,
        "spf": NotRequired[MimeField],
        "dkim": NotRequired[MimeField],
        "dmarc": NotRequired[MimeField],
    },
)


class DeliveryRecipient(TypedDict):
    email: str
    action: str
    status: str
    diagnostic_code: str
    # The Diagnostic-Code, or else what the bounce's text says about this recipient.
    reason: str
    remote_mta: str
    will_retry_until: str


class DeliveryReport(TypedDict):
    reporting_mta: str
    arrival_date: str
    original_envelope_id: str
    recipients: list[DeliveryRecipient]
    # The sent message the report is about, when this site sent it.
    sent_thread_id: str | None
    submission_id: str | None


_OPERATIONS: tuple[
    tuple[Callable[..., object], RouteKind, str, object, object, dict[str, str] | None], ...
] = (
    (
        mail.get_threads,
        "query",
        "threads.list",
        ThreadsInput,
        ThreadPage,
        {"cursor": "cursor", "rows": "rows", "next": "next_cursor"},
    ),
    (
        mail.get_unified_threads,
        "query",
        "unified.threads",
        UnifiedThreadsInput,
        UnifiedThreadPage,
        {"cursor": "cursor", "rows": "rows", "next": "next_cursor"},
    ),
    (mail.get_tab_counts, "query", "tabs.counts", TabCountsInput, list[TabCount], None),
    (
        mail.get_unified_tab_counts,
        "query",
        "unified.tabCounts",
        UnifiedTabCountsInput,
        list[TabCount],
        None,
    ),
    (mail.clear_list, "mutation", "messages.clearList", ClearListInput, Cleared, None),
    (mail.open_conversation, "query", "threads.open", OpenInput, OpenedConversation, None),
    (mail.read_messages, "query", "messages.read", ReadInput, list[MessageContent], None),
    (
        mail.search_mails,
        "query",
        "messages.search",
        SearchInput,
        SearchPage,
        {"offset": "start", "rows": "rows", "total": "total"},
    ),
    (mail.get_mime_message, "query", "messages.mime", NameInput, MimeMessage, None),
    (
        mail.get_unsubscribe_options,
        "query",
        "messages.unsubscribeOptions",
        IdsInput,
        dict[str, UnsubscribeOption],
        None,
    ),
    (
        mail.unsubscribe_mail,
        "mutation",
        "messages.unsubscribe",
        UnsubscribeInput,
        Literal["one_click", "mailto", "already"],
        None,
    ),
    (mail.get_delivery_status, "query", "messages.deliveryStatus", IdInput, DeliveryReport, None),
    (mail.create_mail, "mutation", "messages.create", CreateInput, DraftResult, None),
    (mail.react, "mutation", "messages.react", ReactInput, SendResult, None),
    (mail.update_draft_mail, "mutation", "messages.updateDraft", UpdateInput, DraftResult, None),
    (mail.delete_mail, "mutation", "messages.deleteDraft", IdInput, type(None), None),
    (mail.act_on_conversations, "mutation", "conversations.act", ActInput, Acted, None),
    (mail.undo_conversation_action, "mutation", "conversations.undo", UndoInput, list[str], None),
    (mail.set_flagged, "mutation", "messages.flag", FlagInput, FlagResult, None),
    (mail.pin_mails, "mutation", "messages.pin", PinInput, PinResult, None),
    (mail.snooze_mails, "mutation", "messages.snooze", SnoozeInput, FiledResult, None),
    (mail.unsnooze_mails, "mutation", "messages.unsnooze", UnsnoozeInput, UnsnoozedResult, None),
    (mail.remind_if_no_reply, "mutation", "messages.remindIfNoReply", RemindInput, ReminderResult, None),
    (
        mail.cancel_reply_reminder,
        "mutation",
        "messages.cancelReplyReminder",
        ThreadReminderInput,
        type(None),
        None,
    ),
    (mail.get_reply_reminder, "query", "messages.replyReminder", ThreadReminderInput, ReminderResult, None),
    (
        mail.dismiss_returned_mail,
        "mutation",
        "messages.dismissReturned",
        DismissReturnedInput,
        ReturnedMarks,
        None,
    ),
    (
        mail.restore_returned_mail,
        "mutation",
        "messages.restoreReturned",
        RestoreReturnedInput,
        type(None),
        None,
    ),
    (mail.set_mails_seen, "mutation", "messages.seen", SeenInput, list[str], None),
    (mail.move_mails, "mutation", "messages.move", MoveInput, type(None), None),
    (mail.file_mails, "mutation", "messages.file", FileInput, FiledResult, None),
    (mail.add_mails_to_mailbox, "mutation", "messages.addToFolder", FolderInput, type(None), None),
    (
        mail.remove_mails_from_mailbox,
        "mutation",
        "messages.removeFromFolder",
        FolderInput,
        type(None),
        None,
    ),
    (mail.set_mails_mailboxes, "mutation", "messages.setFolders", SetFoldersInput, type(None), None),
    (mail.set_mails_spam_status, "mutation", "messages.spam", SpamInput, list[str], None),
    (mail.empty_user_mailbox, "mutation", "mailboxes.empty", EmptyInput, type(None), None),
    (
        mail.allow_screening_senders,
        "mutation",
        "screener.allow",
        AllowInput,
        dict[str, list[str]],
        None,
    ),
    (
        mail.screen_out_senders,
        "mutation",
        "screener.reject",
        SendersInput,
        dict[str, list[str]],
        None,
    ),
    (mail.undo_screening_verdict, "mutation", "screener.undo", UndoScreenInput, type(None), None),
    (mail.block_senders, "mutation", "screening.block", BlockInput, BlockResult, None),
    (mail.junk_senders_inbox_mail, "mutation", "screening.junkInbox", SendersInput, list[str], None),
    (
        scheduled.get_submissions,
        "query",
        "scheduled.list",
        SubmissionsInput,
        SubmissionPage,
        {"offset": "start", "rows": "rows", "total": "total"},
    ),
    (scheduled.get_scheduled_mail, "query", "scheduled.get", IdInput, SubmissionDetail, None),
    (
        scheduled.reschedule_mail,
        "mutation",
        "scheduled.reschedule",
        RescheduleInput,
        RescheduleResult,
        None,
    ),
    (scheduled.send_scheduled_mail_now, "mutation", "scheduled.sendNow", IdInput, SendResult, None),
    (scheduled.cancel_scheduled_mail, "mutation", "scheduled.cancel", IdInput, IdResult, None),
    (scheduled.retry_failed_mail, "mutation", "scheduled.retry", IdInput, IdResult, None),
    (scheduled.dismiss_failed_mail, "mutation", "scheduled.dismiss", IdInput, type(None), None),
)


CONTRACT_ROUTES = (
    *(
        Route(
            "POST",
            f"/api/method/{handler.__module__}.{handler.__name__}",
            handler.__name__,
            kind=kind,
            public_name=public_name,
            body=body,
            output=output,
            envelope="message",
            page=page,
            errors=(frappe.PermissionError, frappe.ValidationError),
        )
        for handler, kind, public_name, body, output, page in _OPERATIONS
    ),
    Route(
        "POST",
        "/api/method/suite.mail.doctype.mail_message.mail_message.bulk_delete",
        "delete_messages",
        kind="mutation",
        public_name="messages.delete",
        body=NamesInput,
        output=type(None),
        envelope="message",
    ),
    Route(
        "POST",
        "/api/method/suite.mail.api.mail.fetch_mail_as_eml",
        "fetch_mail_as_eml",
        kind="query",
        public_name="messages.download",
        body=NameInput,
        response_bytes=True,
    ),
)
