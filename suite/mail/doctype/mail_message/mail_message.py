# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json
import re
from collections.abc import Callable
from contextlib import suppress
from datetime import datetime
from email.utils import formataddr
from functools import cached_property
from typing import Any, Literal, TypedDict
from urllib.parse import quote
from uuid import uuid7

import frappe
from bs4 import BeautifulSoup
from frappe import _
from frappe.model.document import Document
from frappe.push_notification import PushNotification
from frappe.utils import (
    cint,
    escape_html,
    random_string,
    time_diff_in_seconds,
)
from jmap import MethodError

from suite.mail import classification
from suite.mail.doctype.mail_queue.mail_queue import MailQueue
from suite.mail.doctype.sieve_script.sieve_script import UNSCREENED_KEYWORD
from suite.mail.doctype.user_account.user_account import get_account_users, get_user_for_jmap_account
from suite.mail.jmap import (
    SetResult,
    SuiteJMAPClient,
    account_view,
    chunked_get,
    chunked_set,
    download_blobs,
    get_account_client,
    get_cached_mailboxes,
    get_email_state,
    get_jmap_client,
    get_mailbox_id_by_role,
    omit_none,
)
from suite.mail.pins import pin_keyword, takes_pins
from suite.mail.store import (
    Entity,
    get_blob_store,
    get_data_store,
    get_email_address_index,
    rebuild_email_address_index,
)
from suite.mail.store.quota import record_message_access
from suite.mail.utils import (
    get_config,
    log_mail_error,
)
from suite.mail.utils.dt import normalize_utc_z, to_user_timezone
from suite.mail.utils.email_parser import EmailParser
from suite.mail.utils.logger import count_full_reads, get_push_logger
from suite.mail.utils.quoted_content import strip_quote_trail
from suite.mail.utils.reaction import MAILING_LIST_PROPERTIES, from_mailing_list, read_reactions
from suite.mail.utils.user import get_account_emails, get_sync_state, update_sync_state
from suite.utils import clean_text, convert_html_to_text, enqueue_job, parse_filters, text_of, user_context
from suite.utils.dt import get_utc_now
from suite.utils.lock import acquire_lock, release_lock
from suite.utils.validation import JSONList

PREVIEW_MAX_LENGTH = 256

EMAIL_PROPERTIES = [
    "id",
    "blobId",
    "threadId",
    "mailboxIds",
    "keywords",
    "size",
    "receivedAt",
    "sentAt",
    "hasAttachment",
    "subject",
    "preview",
    "from",
    "to",
    "cc",
    "bcc",
    "replyTo",
    "sender",
    "messageId",
    "inReplyTo",
    "references",
    "htmlBody",
    "textBody",
    "bodyValues",
    "attachments",
    *MAILING_LIST_PROPERTIES,
]


def _split_name(name: str) -> tuple[str, str]:
    """A message's name is `<account>|<email id>`; any other name names no message."""
    account, separator, id = (name or "").partition("|")
    if not separator or not account or not id or "|" in id:
        raise frappe.DoesNotExistError(_("Message not found or you do not have permission to view it."))
    return account, id


class MailMessage(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        from suite.mail.doctype.email_address.email_address import EmailAddress
        from suite.mail.doctype.mail_message_mailbox.mail_message_mailbox import MailMessageMailbox
        from suite.mail.doctype.mail_message_part.mail_message_part import MailMessagePart
        from suite.mail.doctype.mail_message_recipient.mail_message_recipient import MailMessageRecipient

        _bcc: DF.Data | None
        _cc: DF.Data | None
        _from: DF.Data | None
        _html_body: DF.Table[MailMessagePart]
        _text_body: DF.Table[MailMessagePart]
        _to: DF.Data | None
        account: DF.Link
        after: DF.Datetime | None
        answered: DF.Check
        attachments: DF.Table[MailMessagePart]
        before: DF.Datetime | None
        blob_id: DF.Data | None
        body: DF.Data | None
        draft: DF.Check
        flagged: DF.Check
        forwarded: DF.Check
        from_email: DF.Data | None
        from_name: DF.Data | None
        has_attachment: DF.Check
        has_keyword: DF.Data | None
        html_body: DF.Code | None
        id: DF.Data | None
        in_mailbox: DF.Data | None
        in_reply_to: DF.Data | None
        junk: DF.Check
        keywords: DF.JSON | None
        mailboxes: DF.Table[MailMessageMailbox]
        max_size: DF.Int
        message_id: DF.Data | None
        min_size: DF.Int
        not_keyword: DF.Data | None
        preview: DF.Code | None
        received_after: DF.Float
        received_at: DF.Datetime | None
        recipients: DF.Table[MailMessageRecipient]
        reply_to: DF.Table[EmailAddress]
        seen: DF.Check
        sender_email: DF.Data | None
        sender_name: DF.Data | None
        sent_at: DF.Datetime | None
        size: DF.Int
        subject: DF.SmallText | None
        text: DF.Data | None
        text_body: DF.Code | None
        thread_id: DF.Data | None
    # end: auto-generated types

    @property
    def to(self) -> list[dict[str, str | None]]:
        """Returns the recipients in the To field."""

        return self._get_recipients("To")

    @property
    def cc(self) -> list[dict[str, str | None]]:
        """Returns the recipients in the Cc field."""

        return self._get_recipients("Cc")

    @property
    def bcc(self) -> list[dict[str, str | None]]:
        """Returns the recipients in the Bcc field."""

        return self._get_recipients("Bcc")

    @property
    def spf_pass(self) -> int:
        """Returns SPF pass status."""

        return cint(self.authentication_results.get("spf_pass"))

    @property
    def dkim_pass(self) -> int:
        """Returns DKIM pass status."""

        return cint(self.authentication_results.get("dkim_pass"))

    @property
    def dmarc_pass(self) -> int:
        """Returns DMARC pass status."""

        return cint(self.authentication_results.get("dmarc_pass"))

    @property
    def spf_description(self) -> str | None:
        """Returns SPF description."""

        return self.authentication_results.get("spf_description")

    @property
    def dkim_description(self) -> str | None:
        """Returns DKIM description."""

        return self.authentication_results.get("dkim_description")

    @property
    def dmarc_description(self) -> str | None:
        """Returns DMARC description."""

        return self.authentication_results.get("dmarc_description")

    @cached_property
    def from_ip(self) -> str | None:
        """Returns the IP address of the sender."""

        if not self.parsed_message:
            return

        if header := self.parsed_message.get_header("Received"):
            ip_pattern = re.compile(r"\[(?P<ip>[\d\.]+|[a-fA-F0-9:]+)")
            ip_match = ip_pattern.search(header)
            return ip_match.group("ip") if ip_match else None

    @cached_property
    def from_host(self) -> str | None:
        """Returns the host of the sender."""

        if not self.parsed_message:
            return

        if header := self.parsed_message.get_header("Received"):
            host_pattern = re.compile(r"from\s+(?P<host>[^\s]+)")
            host_match = host_pattern.search(header)
            return host_match.group("host") if host_match else None

    @cached_property
    def spam_score(self) -> float:
        """Returns the spam score of the email."""

        if not self.parsed_message:
            return 0.0

        if header := self.parsed_message.get_header("X-Spam-Status"):
            score_pattern = re.compile(r"score=(-?\d+\.?\d*)")
            score_match = score_pattern.search(header)
            return float(score_match.group(1)) if score_match else 0.0

    @property
    def message(self) -> str | None:
        """Returns the message content if available."""

        cached_blobs = _get_cached_blobs(self.account, [self.blob_id])
        if content := cached_blobs.get(self.blob_id):
            return content.decode("utf-8")

    @cached_property
    def parsed_message(self) -> EmailParser | None:
        """Returns the parsed Mail Message."""

        if self.message:
            return EmailParser(self.message)

    @cached_property
    def authentication_results(self) -> dict[str, int | str]:
        """Returns the authentication results of the email."""

        if not self.parsed_message:
            return {}

        return self.parsed_message.get_authentication_results()

    @cached_property
    def email_type(self) -> str:
        """Returns the type of email (Sent or Received)."""

        email_type = "Received"
        account_addresses = get_account_emails(self.account)

        if self.from_email in account_addresses or (
            hasattr(self, "sender_email") and self.sender_email in account_addresses
        ):
            email_type = "Sent"

        return email_type

    def autoname(self) -> None:
        self.name = f"{self.account}|{uuid7()!s}"

    def db_insert(self, *args, **kwargs) -> None:
        raise NotImplementedError

    def load_from_db(self) -> MailMessage:
        account, id = _split_name(self.name)
        if messages := get_messages(account, ids=[id]):
            return super(Document, self).__init__(messages[0])

        frappe.throw(_("Message not found or you do not have permission to view it."))

    def db_update(self) -> None:
        raise NotImplementedError

    def delete(self) -> None:
        account, id = _split_name(self.name)
        delete_messages(account, [id])

    @staticmethod
    def get_list(filters=None, page_length=20, **kwargs) -> list:
        filters = parse_filters(filters)

        id = filters.get("id")
        account = filters.get("account")

        if not account:
            frappe.msgprint(_("Please select an account to view messages."), alert=True)
            return []

        if not get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=False):
            frappe.msgprint(_("You do not have permission to view messages for this account."), alert=True)
            return []

        if id:
            messages = get_messages(account, ids=[id])
            total = len(messages)
        else:
            filter = {
                prop: value
                for field, prop in {
                    "in_mailbox": "inMailbox",
                    "_from": "from",
                    "_to": "to",
                    "_cc": "cc",
                    "_bcc": "bcc",
                    "text": "text",
                    "body": "body",
                    "subject": "subject",
                    "min_size": "minSize",
                    "max_size": "maxSize",
                    "has_keyword": "hasKeyword",
                    "not_keyword": "notKeyword",
                }.items()
                if (value := filters.get(field))
            }

            if filters.get("has_attachment"):
                filter["hasAttachment"] = True

            # The API listens UTC: a naive filter value is read as UTC, not system time.
            for field in ("before", "after"):
                if value := filters.get(field):
                    filter[field] = normalize_utc_z(value)

            limit = cint(kwargs.get("start")) + page_length
            messages, total = fetch_messages(account, filter, limit=limit)

        frappe.cache.set_value(_get_total_cache_key(account), total, expires_in_sec=600)

        fields_to_remove = [
            "mailboxes",
            "reply_to",
            "recipients",
            "preview",
            "html_body",
            "text_body",
            "attachments",
            "keywords",
            "_html_body",
            "_text_body",
        ]
        for message in messages:
            for field in fields_to_remove:
                message.pop(field, None)

        if not messages:
            frappe.msgprint(_("No messages found."), alert=True)

        return messages

    @staticmethod
    def get_count(filters=None, **kwargs) -> int:
        filters = parse_filters(filters)
        account = filters.get("account")

        if account:
            if get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=False):
                return cint(frappe.cache.get_value(_get_total_cache_key(account)))

        return 0

    @staticmethod
    def get_stats(**kwargs) -> dict:
        return {}

    def validate_draft(self) -> None:
        """Raise an exception if the message is a draft."""

        if self.draft:
            frappe.throw(
                _("Mail Message {0} is a draft. Please send it before performing this action.").format(
                    frappe.bold(self.name)
                )
            )

    @frappe.whitelist()
    def save_draft(self) -> MailQueue:
        """Save the Mail Message as a draft."""

        return self._update_or_submit_draft(save_as_draft=True)

    @frappe.whitelist()
    def submit(self, send_at: str | None = None) -> MailQueue:
        """Submit the draft Mail Message. `send_at` (system-time string) schedules delivery via FUTURERELEASE."""

        return self._update_or_submit_draft(save_as_draft=False, send_at=send_at)

    @frappe.whitelist()
    def move_to_mailbox(self, mailbox_id: str) -> None:
        """Move the Mail Message to a specified mailbox."""

        self.validate_draft()
        move_messages_to_mailbox(self.account, [self.id], mailbox_id)
        self.reload()

    @frappe.whitelist()
    def add_to_mailbox(self, mailbox_id: str) -> None:
        """Add the Mail Message to a specified mailbox."""

        self.validate_draft()
        add_messages_to_mailbox(self.account, [self.id], mailbox_id)
        self.reload()

    @frappe.whitelist()
    def remove_from_mailbox(self, mailbox_id: str) -> None:
        """Remove the Mail Message from a specified mailbox."""

        self.validate_draft()
        remove_messages_from_mailbox(self.account, [self.id], mailbox_id)
        self.reload()

    @frappe.whitelist()
    def set_seen(self, seen: bool) -> None:
        """Set the Mail Message as seen or unseen."""

        set_seen_status(self.account, [self.id], seen)
        self.reload()

    @frappe.whitelist()
    def set_flagged(self, flagged: bool) -> None:
        """Set the Mail Message as flagged or unflagged."""

        set_flagged_status(self.account, [self.id], flagged)
        self.reload()

    @frappe.whitelist()
    def reply(self) -> MailQueue:
        """Reply to the Mail Message."""

        recipients = []

        if self.email_type == "Sent":
            # To = original To
            for rcpt in self.recipients:
                if rcpt.type == "To":
                    recipients.append(
                        {"type": rcpt.type, "display_name": rcpt.display_name, "email": rcpt.email}
                    )

        elif self.email_type == "Received":
            # To = Reply-To if present, else From
            if self.reply_to:
                recipients.extend(
                    {"type": "To", "display_name": rt.display_name, "email": rt.email} for rt in self.reply_to
                )
            else:
                recipients.append({"type": "To", "display_name": self.from_name, "email": self.from_email})

        return self._reply(recipients)

    @frappe.whitelist()
    def reply_all(self) -> MailQueue:
        """Reply to all recipients of the Mail Message."""

        recipients = []

        if self.email_type == "Sent":
            # To = original To
            # Cc = original Cc
            for rcpt in self.recipients:
                if rcpt.type in ["To", "Cc"]:
                    recipients.append(
                        {"type": rcpt.type, "display_name": rcpt.display_name, "email": rcpt.email}
                    )

        elif self.email_type == "Received":
            # To = Reply-To if present, else From
            if self.reply_to:
                recipients.extend(
                    {"type": "To", "display_name": rt.display_name, "email": rt.email} for rt in self.reply_to
                )
            else:
                recipients.append({"type": "To", "display_name": self.from_name, "email": self.from_email})

            # Cc = (original To + original Cc) minus account addresses
            account_addresses = get_account_emails(self.account)
            for rcpt in self.recipients:
                if rcpt.type in ["To", "Cc"] and rcpt.email not in account_addresses:
                    recipients.append({"type": "Cc", "display_name": rcpt.display_name, "email": rcpt.email})

        return self._reply(recipients)

    @frappe.whitelist()
    def forward(self) -> MailQueue:
        """Forward the Mail Message."""

        self.validate_draft()

        formatted_sent_at = to_user_timezone(self.sent_at).strftime("%a, %B %-d, %Y at %-I:%M %p")
        forward_html_body = (
            "<p>---------- Forwarded message ---------</p>"
            '<table border="0" cellpadding="0" cellspacing="10">'
            f"<tr><td><b>From:</b></td><td>{escape_html(formataddr([self.from_name, self.from_email]))}</td></tr>"
            f"<tr><td><b>Date:</b></td><td>{formatted_sent_at}</td></tr>"
            f"<tr><td><b>Subject:</b></td><td>{escape_html(self.subject or '')}</td></tr>"
        )
        forward_text_body = (
            "---------- Forwarded message ---------\n"
            f"From: {formataddr([self.from_name, self.from_email])}\n"
            f"Date: {formatted_sent_at}\n"
            f"Subject: {self.subject or ''}\n"
        )

        if to := ", ".join(
            [formataddr([rcpt["name"], rcpt["email"]]) for rcpt in self._get_recipients("To")]
        ):
            forward_html_body += f"<tr><td><b>To:</b></td><td>{escape_html(to)}</td></tr>"
            forward_text_body += f"To: {to}\n"
        if cc := ", ".join(
            [formataddr([rcpt["name"], rcpt["email"]]) for rcpt in self._get_recipients("Cc")]
        ):
            forward_html_body += f"<tr><td><b>Cc:</b></td><td>{escape_html(cc)}</td></tr>"
            forward_text_body += f"Cc: {cc}\n"

        original_html_body = self.html_body or ""
        original_text_body = self.text_body or ""

        quoted_html_body = f'<blockquote style="border-left:2px solid #ccc; margin-left:0; padding-left:1em;">{original_html_body}</blockquote>'
        quoted_text_body = "\n> ".join(original_text_body.strip().splitlines())

        forward_html_body += f"</table><br/> {quoted_html_body}"
        forward_html_body = BeautifulSoup(forward_html_body, "html.parser").prettify()
        forward_text_body += f"\n\n> {quoted_text_body}"

        attachments = [
            {
                "file_url": a.file_url,
                "blob_id": a.blob_id,
                "type": a.type,
                "size": a.size,
                "filename": a.filename,
                "disposition": a.disposition,
                "cid": a.cid,
            }
            for a in self.attachments
        ]

        for body_part in self._html_body + self._text_body:
            if body_part.disposition == "inline":
                attachments.append(
                    {
                        "blob_id": body_part.blob_id,
                        "type": body_part.type,
                        "size": body_part.size,
                        "filename": body_part.filename,
                        "disposition": body_part.disposition,
                        "cid": body_part.cid,
                    }
                )

        subject = None
        if self.subject:
            subject = f"Fwd: {self.subject}" if not self.subject.lower().startswith("fwd:") else self.subject

        return MailQueue._create(
            user=get_user_for_jmap_account(self.account, raise_exception=True),
            account=self.account,
            subject=subject,
            html_body=forward_html_body,
            text_body=forward_text_body,
            attachments=attachments,
            forwarded_from_id=self.id,
            do_not_save=True,
        )

    @frappe.whitelist()
    def get_mime_message(self) -> str:
        """Returns the MIME message content."""

        if not self.blob_id:
            frappe.throw(_("Mail Message does not have a blob ID."))

        self.clear_cached_properties()
        return fetch_blob(self.account, self.blob_id).decode("utf-8")

    @frappe.whitelist()
    def load_attachments(self, include_inline: bool = True, include_regular: bool = True) -> None:
        """Load attachments to cache."""

        if not any([self.attachments, self._html_body, self._text_body]):
            return

        blobs = []
        for attachment in self.attachments:
            if (include_inline and attachment.disposition == "inline") or (
                include_regular and attachment.disposition == "attachment"
            ):
                blobs.append((attachment.blob_id, attachment.filename))

        if include_inline:
            for body_part in self._html_body + self._text_body:
                if body_part.disposition == "inline":
                    blobs.append((body_part.blob_id, body_part.filename))

        fetch_blobs(self.account, blobs)

    def clear_cached_properties(self) -> None:
        """Clear cached properties to avoid stale data."""

        for property in [
            "from_ip",
            "from_host",
            "spam_score",
            "parsed_message",
            "authentication_results",
        ]:
            self.__dict__.pop(property, None)

    def _update_or_submit_draft(self, save_as_draft: bool = True, send_at: str | None = None) -> MailQueue:
        """Update or submit the draft Mail Message."""

        if not self.draft:
            frappe.throw(_("Mail Message {0} is not a draft.").format(frappe.bold(self.name)))

        recipients = [
            {"type": rcpt.type, "display_name": rcpt.display_name, "email": rcpt.email}
            for rcpt in self.recipients
        ]
        reply_to = [{"display_name": rt.display_name, "email": rt.email} for rt in self.reply_to]
        attachments = [
            {
                "file_url": a.file_url,
                "blob_id": a.blob_id,
                "type": a.type,
                "size": a.size,
                "filename": a.filename,
                "disposition": a.disposition,
                "cid": a.cid,
            }
            for a in self.attachments
        ]

        return MailQueue._create(
            user=get_user_for_jmap_account(self.account, raise_exception=True),
            account=self.account,
            from_name=self.from_name,
            from_email=self.from_email,
            subject=self.subject,
            reply_to=reply_to,
            recipients=recipients,
            attachments=attachments,
            html_body=self.html_body,
            text_body=None if self.html_body else self.text_body,
            message_id=self.message_id,
            id=self.id,
            in_reply_to=self.in_reply_to,
            save_as_draft=save_as_draft,
            send_at=send_at,
            delivery_mode="Immediate",
        )

    def _reply(self, recipients: list[dict]) -> MailQueue:
        """Returns a unsaved MailQueue object for replying to the Mail Message."""

        self.validate_draft()

        subject = None
        if self.subject:
            subject = f"Re: {self.subject}" if not self.subject.lower().startswith("re:") else self.subject

        return MailQueue._create(
            user=get_user_for_jmap_account(self.account, raise_exception=True),
            account=self.account,
            subject=subject,
            recipients=recipients,
            in_reply_to=self.message_id,
            in_reply_to_id=self.id,
            do_not_save=True,
        )

    def _get_recipients(self, type: Literal["To", "Cc", "Bcc"] | None = None) -> list[dict[str, str | None]]:
        """Returns the recipients."""

        recipients = []
        for rcpt in self.recipients:
            if type and rcpt.type != type:
                continue

            recipients.append({"name": rcpt.display_name, "email": rcpt.email})

        return recipients


@frappe.whitelist()
def bulk_delete(names: JSONList[str]) -> None:
    """Delete multiple Mail Messages based on their names."""

    accounts_map = {}
    for name in names:
        account, id = name.split("|")
        accounts_map.setdefault(account, []).append(id)

    for account, ids in accounts_map.items():
        delete_messages(account, ids)

    frappe.msgprint(_("Mail Messages deleted successfully."), alert=True)


@frappe.whitelist()
def reply(source_name: str, target_doc=None) -> MailQueue:
    """Reply to the Mail Message."""

    source_doc = frappe.get_doc("Mail Message", source_name)
    return source_doc.reply()


@frappe.whitelist()
def reply_all(source_name: str, target_doc=None) -> MailQueue:
    """Reply to all recipients of the Mail Message."""

    source_doc = frappe.get_doc("Mail Message", source_name)
    return source_doc.reply_all()


@frappe.whitelist()
def forward(source_name: str, target_doc=None) -> MailQueue:
    """Forward the Mail Message."""

    source_doc = frappe.get_doc("Mail Message", source_name)
    return source_doc.forward()


def query_message_ids(
    account: str,
    filter: dict | None = None,
    position: int = 0,
    limit: int = 50,
    sort: list[dict] | None = None,
) -> dict:
    """Returns matching message IDs and total count, paging by the server's get limit."""

    client = get_account_client(account)

    ids = []
    total = None
    batch_size = min(limit, client.capabilities.limits.max_objects_in_get)
    sort = sort or [{"property": "receivedAt", "isAscending": False}]

    while len(ids) < limit:
        current_batch_size = min(batch_size, limit - len(ids))

        with client.batch() as b:
            h = b.mail.email.query(
                position=position,
                limit=current_batch_size,
                sort=sort,
                calculate_total=total is None,
                **omit_none(filter=filter),
            )

        result = h.result
        ids.extend(result.ids)

        if total is None:
            total = result.total

        if len(result.ids) < current_batch_size or (total is not None and len(ids) >= total):
            break

        position += len(result.ids)

    return {"ids": ids[:limit], "total": total}


def fetch_messages(
    account: str,
    filter: dict | None = None,
    position: int = 0,
    limit: int = 50,
    sort: list[dict] | None = None,
) -> tuple[list[dict], int]:
    """Returns a list of messages and total count based on the provided filter."""

    messages = []
    data = query_message_ids(account, filter, position, limit, sort)

    ids = data.get("ids", [])
    total = data.get("total", 0)

    messages.extend(get_messages(account, ids=ids))

    return messages[:limit], total


def get_thread_email_ids(account: str, thread_ids: list[str]) -> dict[str, list[str]]:
    """Returns a mapping of thread ID to the email IDs in that thread."""

    client = get_account_client(account)
    threads = chunked_get(
        client, lambda b, chunk: b.mail.thread.get(ids=chunk, properties=["emailIds"]), thread_ids
    )

    return {thread["id"]: thread.get("emailIds", []) for thread in (th.to_wire() for th in threads)}


def get_messages(account: str, ids: list[str]) -> list[dict]:
    """Returns a list of messages for the provided IDs in the same order as ids."""

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)

    cached_messages = _get_cached_messages(account, ids)
    classify = classification.is_enabled()
    mailboxes = get_cached_mailboxes(account)

    messages = {}
    ids_to_fetch = []
    for id in ids:
        cached_message = cached_messages.get(id)
        # A copy cached while classification was off - or before there was any - has never been
        # through it, and would stay without a category for as long as it stayed cached. It is
        # fetched again as if it were not held, the once: the copy that replaces it is marked.
        if cached_message and (cached_message.get("classified") or not classify):
            messages[id] = with_folder_names(cached_message, mailboxes)
        else:
            ids_to_fetch.append(id)

    if ids_to_fetch:
        count_full_reads(len(ids_to_fetch))
        fetched_at = _now()
        client = get_account_client(account)
        emails = chunked_get(
            client,
            lambda b, chunk: b.mail.email.get(
                ids=chunk, properties=full_properties(), fetchAllBodyValues=True
            ),
            ids_to_fetch,
        )
        messages.update(cache_fetched(account, client, [e.to_wire() for e in emails], fetched_at, mailboxes))

    record_message_access(account, list(messages))
    return [messages[id] for id in ids if id in messages]


def full_properties() -> list[str]:
    """What a message is read in full with: classification's headers too while it is on."""

    return (
        EMAIL_PROPERTIES + classification.EMAIL_PROPERTIES
        if classification.is_enabled()
        else EMAIL_PROPERTIES
    )


def with_folder_names(message: dict, mailboxes: list[dict]) -> dict:
    """A cached message with its folders named as they are named now: a folder renamed since it was
    cached kept its old name on it (B15)."""

    names = {mailbox["id"]: mailbox.get("name") for mailbox in mailboxes}
    for folder in message.get("mailboxes") or []:
        folder["mailbox_name"] = names.get(folder["mailbox_id"], folder.get("mailbox_name"))
    return message


def cache_fetched(
    account: str, client: SuiteJMAPClient, emails: list[dict], fetched_at: float, mailboxes: list[dict]
) -> dict[str, dict]:
    """Format, classify and cache messages read in full, by id. `fetched_at` is when the read began."""

    classify = classification.is_enabled()
    # A message from the server is one the cache does not hold, or holds unclassified: new
    # mail, or old mail seen here for the first time. Either may still be without a category.
    owed = classification.classify_emails(client, account, emails, mailboxes) if classify else set()
    # A write that keeps failing is given up on after a few reads: tried on every one, each read of
    # the message was a full one (B23).
    owed -= _given_up(account, owed)

    mailbox_map = {mb["id"]: mb.get("name") for mb in mailboxes}

    messages = {}
    for email in emails:
        message = format_message(account, mailbox_map, email)
        if classify and message["id"] not in owed:
            # Been through classification, whatever came of it: mail the user wrote gets no
            # category and a write can be refused, and neither is a reason to fetch it again.
            # A write that only failed is: left unmarked, the message is tried again when it
            # is next read.
            message["classified"] = 1
        messages[message["id"]] = message

    # A message changed through Suite since this read began may be held here as it was before:
    # it is returned, but left for the next read to cache.
    messages_to_cache = (
        {id: message for id, message in messages.items() if not message.get("date_unknown")}
        if _may_cache(account, fetched_at)
        else {}
    )
    for id in _written_since(account, list(messages_to_cache), fetched_at):
        messages_to_cache.pop(id)
    if messages_to_cache:
        _cache_messages(account, messages_to_cache)
        # A change can land between that check and the write just made: looked at again, and
        # anything changed since this read began goes back out.
        if changed := _written_since(account, list(messages_to_cache), fetched_at):
            get_data_store(account).delete_many(Entity.EMAIL, keys=list(changed))
    return messages


def get_message_ids(
    account: str, thread_ids: list[str], mailbox_id: str | list[str] | None = None
) -> list[str]:
    """Returns the message IDs for the given threads."""

    if not account or not thread_ids:
        frappe.throw(_("Account and Thread IDs are required."))

    try:
        result = get_thread_email_ids(account, thread_ids)
        ids = [id for _thread_id, ids in result.items() for id in ids]

        if not mailbox_id:
            return ids

        client = get_account_client(account)
        emails = [
            e.to_wire()
            for e in chunked_get(
                client, lambda b, chunk: b.mail.email.get(ids=chunk, properties=["id", "mailboxIds"]), ids
            )
        ]
        if isinstance(mailbox_id, str):
            return [email["id"] for email in emails if mailbox_id in email["mailboxIds"]]
        else:
            return [email["id"] for email in emails if not set(mailbox_id).isdisjoint(email["mailboxIds"])]

    except Exception:
        log_mail_error(_("Failed to fetch message IDs."), frappe.get_traceback(with_context=True))
        frappe.throw(_("Failed to fetch message IDs."))


def _update_emails(
    account: str, emails: list[dict], replace_keywords: bool = False, replace_mailboxes: bool = False
) -> SetResult:
    """Update email keywords/mailboxes, as whole-value replacement or per-key patches."""

    payload = {}
    for email in emails:
        payload[email["id"]] = {}

        if keywords := email.get("keywords", {}):
            if replace_keywords:
                payload[email["id"]]["keywords"] = keywords
            else:
                payload[email["id"]].update({f"keywords/{k}": v for k, v in keywords.items()})

        if mailbox_ids := email.get("mailbox_ids", {}):
            if replace_mailboxes:
                payload[email["id"]]["mailboxIds"] = mailbox_ids
            else:
                payload[email["id"]].update({f"mailboxIds/{k}": v for k, v in mailbox_ids.items()})

        if not payload[email["id"]]:
            raise ValueError("At least one of 'keywords' or 'mailbox_ids' must be provided for update.")

    client = get_account_client(account)
    return chunked_set(client, lambda b, chunk: b.mail.email.set(update=chunk), payload)


def _delete_emails(account: str, ids: list[str]) -> None:
    """Delete emails from the server, chunking by the server's set limit."""

    client = get_account_client(account)
    chunked_set(client, lambda b, chunk: b.mail.email.set(destroy=chunk), ids)


def delete_messages(account: str, ids: list[str]) -> None:
    """Delete messages from the server and remove them from the cache."""

    if not account or not ids:
        frappe.throw(_("Account and Mail IDs are required."))

    try:
        _delete_emails(account, ids)
        _remove_cached_messages(account, ids)
    except Exception:
        log_mail_error(
            _("Failed to delete mail(s)"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to delete mail(s)."))


def empty_mailbox(account: str, mailbox_id: str) -> None:
    """Empty the specified mailbox by deleting all messages in it."""

    if not account or not mailbox_id:
        frappe.throw(_("Account and Mailbox ID are required."))

    try:
        client = get_account_client(account)

        while True:
            result = query_message_ids(
                account,
                {"inMailbox": mailbox_id},
                position=0,
                limit=client.capabilities.limits.max_objects_in_get,
            )

            ids = result["ids"]
            if not ids:
                break

            _delete_emails(account, ids)
            _remove_cached_messages(account, ids)
    except Exception:
        log_mail_error(
            _("Failed to empty folder"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to empty folder."))


def move_messages_to_mailbox(account: str, ids: list[str], mailbox_id: str) -> None:
    """Move messages to a different mailbox."""

    if not account or not ids or not mailbox_id:
        frappe.throw(_("Accounts, Mail IDs, and Mailbox ID are required."))

    try:
        emails = [{"id": id, "mailbox_ids": {mailbox_id: True}} for id in ids]
        _update_emails(account, emails, replace_mailboxes=True)
        _remove_cached_messages(account, ids)
    except Exception:
        log_mail_error(
            _("Failed to move mail(s) to folder"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to move mail(s) to folder."))


def _try_update_emails(
    account: str, emails: list[dict], error: str, **replace: bool
) -> tuple[list[str], bool]:
    """Updates emails as far as the server will, returning the ids it updated and whether that was
    all of them: a failure part way still says what it had already updated."""

    try:
        result = _update_emails(account, emails, **replace)
        complete = not result.not_updated
    except Exception as e:
        log_mail_error(error, frappe.get_traceback(with_context=True))
        result, complete = getattr(e, "applied", None) or SetResult(), False
    return [email["id"] for email in emails if email["id"] in result.updated], complete


def try_move_messages(account: str, ids: list[str], mailbox_id: str) -> tuple[list[str], bool]:
    """Moves messages to a mailbox as far as the server will (see `_try_update_emails`)."""

    emails = [{"id": id, "mailbox_ids": {mailbox_id: True}} for id in ids]
    moved, complete = _try_update_emails(
        account, emails, _("Failed to move mail(s) to folder"), replace_mailboxes=True
    )
    _remove_cached_messages(account, moved)
    return moved, complete


def set_messages_mailboxes(account: str, mails: list[dict]) -> None:
    """Restore each message to an exact mailbox membership and junk status (used to undo a move)."""

    if not account or not mails:
        frappe.throw(_("Account and Mails are required."))

    try:
        emails = []
        for mail in mails:
            junk = bool(mail.get("junk"))
            emails.append(
                {
                    "id": mail["id"],
                    "mailbox_ids": {mailbox_id: True for mailbox_id in mail["mailbox_ids"]},
                    "keywords": {"$junk": junk, "$notjunk": not junk},
                }
            )
        _update_emails(account, emails, replace_keywords=False, replace_mailboxes=True)
        _remove_cached_messages(account, [mail["id"] for mail in mails])
    except Exception:
        log_mail_error(
            _("Failed to restore folders for mail(s)"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to restore folders for mail(s)."))


def restore_messages(account: str, snapshot: list[dict]) -> list[str]:
    """Put each message of `snapshot` back as it was: its folders (`mailbox_ids`) and `keywords`,
    whole. A message gone since is left out. The ids put back."""

    if not snapshot:
        return []
    ids = [message["id"] for message in snapshot]
    _note_written(account, ids)
    # Whole values, keywords included when there were none: a patch would keep what was added since.
    result = chunked_set(
        get_account_client(account),
        lambda b, chunk: b.mail.email.set(update=chunk),
        {
            message["id"]: {
                "mailboxIds": dict.fromkeys(message["mailbox_ids"], True),
                "keywords": {keyword: True for keyword, held in message["keywords"].items() if held},
            }
            for message in snapshot
        },
    )
    _remove_cached_messages(account, ids)
    return list(result.updated)


def get_messages_mailboxes(account: str, ids: list[str]) -> list[dict]:
    """Each message's mailbox membership and junk status, as `set_messages_mailboxes` restores them."""

    emails = chunked_get(
        get_account_client(account),
        lambda b, chunk: b.mail.email.get(ids=chunk, properties=["id", "mailboxIds", "keywords"]),
        ids,
    )
    return [
        {
            "id": email["id"],
            "mailbox_ids": [mailbox_id for mailbox_id, held in email["mailboxIds"].items() if held],
            "junk": int(bool((email.get("keywords") or {}).get("$junk"))),
        }
        for email in (e.to_wire() for e in emails)
    ]


def add_messages_to_mailbox(account: str, ids: list[str], mailbox_id: str) -> None:
    """Add messages to a mailbox without removing them from existing mailboxes."""

    if not account or not ids or not mailbox_id:
        frappe.throw(_("Accounts, Mail IDs, and Mailbox ID are required."))

    try:
        emails = [{"id": id, "mailbox_ids": {mailbox_id: True}} for id in ids]
        _update_emails(account, emails, replace_mailboxes=False)
        _remove_cached_messages(account, ids)
    except Exception:
        log_mail_error(
            _("Failed to add mail(s) to folder"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to add mail(s) to folder."))


def remove_messages_from_mailbox(account: str, ids: list[str], mailbox_id: str) -> None:
    """Remove messages from a mailbox without deleting them."""

    if not account or not ids or not mailbox_id:
        frappe.throw(_("Accounts, Mail IDs, and Mailbox ID are required."))

    try:
        emails = [{"id": id, "mailbox_ids": {mailbox_id: False}} for id in ids]
        _update_emails(account, emails, replace_mailboxes=False)
        _remove_cached_messages(account, ids)
    except Exception:
        log_mail_error(
            _("Failed to remove mail(s) from folder"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to remove mail(s) from folder."))


def _patch_cached(account: str, ids: list[str], patch: Callable[[dict], None]) -> set[str]:
    """Change the cached copies of these messages in place, as `patch` does to each; the ids changed.

    Read and written in one transaction (see DataStore.update_many): two patches at once both land,
    and a copy evicted meanwhile stays evicted rather than coming back stale (B13).
    """

    def change(message: dict) -> dict:
        patch(message)
        return message

    return get_data_store(account).update_many(Entity.EMAIL, ids, change)


def _set_keyword(message: dict, keyword: str, held: bool) -> None:
    keywords = json.loads(message["keywords"])
    if held:
        keywords[keyword] = True
    else:
        keywords.pop(keyword, None)
    message["keywords"] = json.dumps(keywords, indent=4)
    if keyword.startswith("$") and keyword[1:] in FLAG_KEYWORDS:
        message[keyword[1:]] = cint(held)


def _cache_seen(account: str, ids: list[str], seen: bool) -> None:
    """Bring the cached copies of these messages in line with their new seen status."""

    _patch_cached(account, ids, lambda message: _set_keyword(message, "$seen", seen))


def try_set_seen(account: str, ids: list[str], seen: bool = True) -> tuple[list[str], bool]:
    """Sets the seen status of messages as far as the server will (see `_try_update_emails`)."""

    emails = [{"id": id, "keywords": {"$seen": seen}} for id in ids]
    _note_written(account, ids)
    changed, complete = _try_update_emails(
        account, emails, _("Failed to set seen status for mail(s)"), replace_keywords=False
    )
    _cache_seen(account, changed, seen)
    _note_written(account, changed)
    return changed, complete


def set_seen_status(account: str, ids: list[str], seen: bool = True) -> None:
    """Set the seen status for messages."""

    if not account or not ids:
        frappe.throw(_("Account and Mail IDs are required."))

    _note_written(account, ids)
    try:
        emails = [{"id": id, "keywords": {"$seen": seen}} for id in ids]
        _update_emails(account, emails, replace_keywords=False)
        _cache_seen(account, ids, seen)
        _note_written(account, ids)

    except Exception:
        log_mail_error(
            _("Failed to set seen status for mail(s)"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to set seen status for mail(s)."))


def is_unscreened_message(message: dict) -> bool:
    """Whether the message is from a sender nobody has allowed or denied yet (UNSCREENED_KEYWORD)."""

    keywords = message.get("keywords") or {}
    if isinstance(keywords, str):
        keywords = json.loads(keywords or "{}")
    return bool(keywords.get(UNSCREENED_KEYWORD))


def set_unscreened_status(account: str, ids: list[str], unscreened: bool) -> None:
    """Put the unscreened keyword on messages, or take it off (see UNSCREENED_KEYWORD)."""

    if not account or not ids:
        frappe.throw(_("Account and Mail IDs are required."))

    _note_written(account, ids)
    try:
        # A null patch removes a keyword; JMAP has no false keyword.
        value = True if unscreened else None
        _update_emails(account, [{"id": id, "keywords": {UNSCREENED_KEYWORD: value}} for id in ids])

        _patch_cached(account, ids, lambda message: _set_keyword(message, UNSCREENED_KEYWORD, unscreened))
        _note_written(account, ids)

    except Exception:
        log_mail_error(
            _("Failed to change the screening of mail(s)"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to change the screening of mail(s)."))


def set_flagged_status(account: str, ids: list[str], flagged: bool = True) -> None:
    """Set the flagged status for messages."""

    if not account or not ids:
        frappe.throw(_("Account and Mail IDs are required."))

    _note_written(account, ids)
    try:
        emails = [{"id": id, "keywords": {"$flagged": flagged}} for id in ids]
        _update_emails(account, emails, replace_keywords=False)

        _patch_cached(account, ids, lambda message: _set_keyword(message, "$flagged", flagged))
        _note_written(account, ids)

    except Exception:
        log_mail_error(
            _("Failed to set flagged status for mail(s)"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to set flagged status for mail(s)."))


def set_pinned_status(
    account: str, ids: list[str], pinned: bool = True, mailbox: str | None = None
) -> list[str]:
    """Pin the conversation these messages are in a folder, or unpin it there; returns the messages
    changed.

    A pin belongs to the folder it is made in, the Inbox unless `mailbox` names another that takes
    pins (see suite.mail.pins). It goes on what the messages hold in that folder, under the folder's
    own keyword; it comes off all of them, wherever each is now.
    """

    if not account or not ids:
        frappe.throw(_("Account and Mail IDs are required."))

    mailboxes = get_cached_mailboxes(account)
    inbox = next((m["id"] for m in mailboxes if (m.get("role") or "").lower() == "inbox"), None)
    folder = mailbox or inbox
    if not any(m["id"] == folder and takes_pins(m) for m in mailboxes):
        frappe.throw(_("Mail in this folder can't be pinned."))
    keyword = pin_keyword(folder, inbox)

    if pinned:
        ids = [mail["id"] for mail in get_messages_mailboxes(account, ids) if folder in mail["mailbox_ids"]]
        if not ids:
            frappe.throw(_("Only mail in this folder can be pinned here."))

    try:
        # A null patch removes a keyword; JMAP has no false keyword.
        value = True if pinned else None
        _update_emails(account, [{"id": id, "keywords": {keyword: value}} for id in ids])
    except Exception:
        log_mail_error(_("Failed to change the pin of mail(s)"), frappe.get_traceback(with_context=True))
        frappe.throw(_("Failed to change the pin of mail(s)."))

    # The cached copies go rather than being patched: a read already on its way can't cache a message
    # as it was (see get_messages).
    _remove_cached_messages(account, ids)
    return ids


def set_spam_status(account: str, ids: list[str], spam: bool = True) -> None:
    """Set the spam status for messages."""

    if not account or not ids:
        frappe.throw(_("Account and Mail IDs are required."))

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)

    try:
        mailbox_id = get_mailbox_id_by_role(
            account, "junk" if spam else "inbox", create_if_not_exists=True, raise_exception=True
        )
        emails = [
            {"id": id, "mailbox_ids": {mailbox_id: True}, "keywords": {"$junk": spam, "$notjunk": not spam}}
            for id in ids
        ]
        _update_emails(account, emails, replace_keywords=False, replace_mailboxes=True)

        _remove_cached_messages(account, ids)
    except Exception:
        log_mail_error(
            _("Failed to set spam status for mail(s)"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to set spam status for mail(s)."))


def fetch_blob(account: str, blob_id: str, name: str | None = None) -> bytes:
    """Fetch the content of a blob."""

    return fetch_blobs(account, [(blob_id, name)])[blob_id]


def fetch_blobs(account: str, blobs: list[str] | list[tuple[str, str | None]]) -> dict[str, bytes]:
    """Fetch blobs for the provided blob IDs."""

    if not account:
        frappe.throw(_("Account is required."))

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)

    if isinstance(blobs, list) and all(isinstance(b, str) for b in blobs):
        blobs = [(blob_id, None) for blob_id in blobs]

    cached_blobs = _get_cached_blobs(account, [blob_id for blob_id, _name in blobs])

    result = {}
    blobs_to_fetch = []
    for blob_id, _name in blobs:
        if cached_content := cached_blobs.get(blob_id):
            result[blob_id] = cached_content
        else:
            blobs_to_fetch.append((blob_id, _name))

    if not blobs_to_fetch:
        return result

    try:
        client = get_account_client(account)
        fetched_blobs = download_blobs(client, blobs_to_fetch)

        blobs_to_cache = {}
        for blob_id, content in fetched_blobs.items():
            blobs_to_cache[blob_id] = content
            result[blob_id] = content

        if blobs_to_cache:
            _cache_blobs(account, blobs_to_cache)

        return result
    except Exception:
        log_mail_error(
            _("Failed to fetch blob(s)"),
            frappe.get_traceback(with_context=True),
        )
        frappe.throw(_("Failed to fetch blob(s)."))


def preview_from_html(html_body: str) -> str:
    """Returns preview text for an HTML body, excluding the quoted reply trail."""

    return body_and_preview(html_body, {})[1]


# The keywords a message's flags are read from, each `$<flag>`.
FLAG_KEYWORDS = ("draft", "junk", "seen", "flagged", "answered", "forwarded")


def mutable_fields(account: str, mailbox_map: dict, keywords: dict, mailbox_ids: dict) -> dict:
    """The fields of a formatted message that change: what its keywords and folders say.

    The rest of a message never changes in JMAP, so these are all a change to it touches, in a full
    message (`format_message`) and in a skeleton (`suite.mail.conversations`) alike.
    """

    return {
        "keywords": json.dumps(keywords, indent=4),
        "mailboxes": format_mailboxes(account, mailbox_map, mailbox_ids),
        **{key: cint(keywords.get(f"${key}", False)) for key in FLAG_KEYWORDS},
    }


def format_mailboxes(account: str, mailbox_map: dict, mailbox_ids: dict) -> list[dict]:
    """A message's JMAP `mailboxIds` as the folders it is in."""

    return [
        {
            "mailbox": f"{account}|{mailbox_id}",
            "mailbox_id": mailbox_id,
            "mailbox_name": mailbox_map.get(mailbox_id),
        }
        for mailbox_id, held in mailbox_ids.items()
        if held
    ]


def format_part(part: dict) -> dict:
    """A JMAP EmailBodyPart, as far as it was read, in a formatted message's fields."""

    return {
        "part_id": part.get("partId"),
        "blob_id": part.get("blobId"),
        "size": part.get("size"),
        "filename": part.get("name"),
        "type": part.get("type"),
        "charset": part.get("charset"),
        "disposition": part.get("disposition"),
        # No content id is none: one made up per read made every read of a message differ (B8).
        "cid": part.get("cid"),
        "language": str(part.get("language")),
        "location": part.get("location"),
    }


def format_attachment_parts(account: str, parts: list[dict]) -> list[dict]:
    """A message's attachment parts, each with the URL it downloads from."""

    attachments = [format_part(part) for part in parts]
    for attachment in attachments:
        if blob_id := attachment["blob_id"]:
            params = f"account={account}&blob_id={blob_id}"
            if filename := attachment["filename"]:
                params += f"&filename={quote(filename)}"
            attachment["url"] = f"/api/method/suite.mail.api.mail.get_attachment?{params}"
    return attachments


def recipients_of(message: dict) -> list[dict]:
    """A message's To, Cc and Bcc, each with its kind."""

    return [
        {"type": key.title(), "display_name": recipient["name"], "email": recipient["email"]}
        for key in ("to", "cc", "bcc")
        for recipient in message.get(key) or []
    ]


def format_message(account: str, mailbox_map: dict, message: dict) -> dict:
    """Returns a formatted message dictionary for the provided message data."""

    # Served in UTC ``...Z`` — Stalwart's offset form (e.g. ``-05:00``) is normalized here.
    # Ref: https://github.com/stalwartlabs/stalwart/discussions/2891
    try:
        received_at = normalize_utc_z(message["receivedAt"])
    except Exception:
        received_at = None
    # A message with no date of its own at all is dated now, and never cached as dated so (B12).
    date_unknown = not received_at and not message["sentAt"]
    if not received_at:
        message["receivedAt"] = message["sentAt"] or normalize_utc_z(get_utc_now())
        received_at = normalize_utc_z(message["receivedAt"])

    if not message["sentAt"]:
        message["sentAt"] = message["receivedAt"]

    sent_at = normalize_utc_z(message["sentAt"])
    formatted_message = {
        "account": account,
        "sent_at": sent_at,
        "creation": sent_at,
        "id": message["id"],
        "size": message["size"],
        "modified": received_at,
        "received_at": received_at,
        "blob_id": message["blobId"],
        "subject": message["subject"],
        "thread_id": message["threadId"],
        "name": f"{account}|{message['id']}",
        "has_attachment": cint(message["hasAttachment"]),
        "has_body": 1,
        "received_after": time_diff_in_seconds(received_at, sent_at),
        "mailing_list": cint(from_mailing_list(message)),
    }

    for key in ["sender", "from"]:
        formatted_message[f"{key}_name"] = message[key][0]["name"] if message[key] else None
        formatted_message[f"{key}_email"] = message[key][0]["email"] if message[key] else None

    formatted_message["reply_to"] = []
    if reply_to := message["replyTo"]:
        for rt in reply_to:
            formatted_message["reply_to"].append({"display_name": rt["name"], "email": rt["email"]})

    formatted_message["recipients"] = recipients_of(message)

    # RFC 8621: htmlBody falls back to the text parts when a message carries no HTML, and
    # textBody to the HTML parts when it carries no plain text. Taken without checking the
    # part's type, a plain-text mail lands in html_body and the reader treats prose as markup.
    for key, field, wanted in (
        ("htmlBody", "html_body", "text/html"),
        ("textBody", "text_body", "text/plain"),
    ):
        part = next((p for p in message.get(key) or [] if p.get("type") == wanted), None)
        body_values = message.get("bodyValues") or {}
        formatted_message[field] = body_values.get(part["partId"], {}).get("value") if part else None

    formatted_message["attachments"] = format_attachment_parts(account, message["attachments"])
    if html_body := formatted_message["html_body"]:
        inline = {a["cid"]: a["url"] for a in formatted_message["attachments"] if a["cid"] and a.get("url")}
        formatted_message["html_body"], preview = body_and_preview(html_body, inline)
    elif text_body := formatted_message["text_body"]:
        preview = clean_text(text_body)
    else:
        preview = message.get("preview") or ""
    formatted_message["preview"] = preview[:PREVIEW_MAX_LENGTH]

    formatted_message.update(mutable_fields(account, mailbox_map, message["keywords"], message["mailboxIds"]))

    for key, field in {"messageId": "message_id", "inReplyTo": "in_reply_to"}.items():
        formatted_message[field] = message[key][0] if message[key] else None

    formatted_message["_html_body"] = [format_part(p) for p in message["htmlBody"]]
    formatted_message["_text_body"] = [format_part(p) for p in message["textBody"]]
    if date_unknown:
        formatted_message["date_unknown"] = 1

    return formatted_message


def body_and_preview(html_body: str, inline: dict[str, str]) -> tuple[str, str]:
    """A message's HTML with each inline image (`cid:` source, by content id) pointed at its
    download, and its preview, from one parse of it (P4): it was parsed again for each image."""

    soup = BeautifulSoup(html_body, "html.parser")
    if inline:
        for img in soup.find_all("img", src=True):
            cid = img["src"].removeprefix("cid:") if img["src"].startswith("cid:") else None
            if cid and (url := inline.get(cid)):
                img["data-cid"] = cid
                img["src"] = url
        html_body = str(soup)
    # Strip the same quote trails the client collapses (see EmailContent.vue) so the preview
    # surfaces the new content instead of "On ... wrote:" and everything below it.
    strip_quote_trail(soup)
    # A message that is nothing but a quote would otherwise get a blank preview.
    return html_body, text_of(soup) or convert_html_to_text(html_body)


def _get_total_cache_key(account: str) -> str:
    """Returns cache key for total messages."""

    return f"jmap:message:{account}:total"


def _get_cached_messages(account: str, ids: list[str]) -> dict[str, dict | None]:
    """Returns a dictionary of cached messages for the provided IDs."""

    store = get_data_store(account)
    return store.get_many(Entity.EMAIL, keys=ids)


def _cache_messages(account: str, messages: dict[str, dict]) -> None:
    """Store messages in cache with the message ID as the key, and index their addresses for search.

    Only messages the cache hasn't held before are indexed: caching runs again on every flag change,
    and indexing is safe to repeat but not free. A message is cached only once it is indexed, so a
    failed index write uncaches it and the next fetch tries again. If the store will not give it up
    either, an index rebuild is queued. A message back after eviction may be old, so it only fills
    in names the index lacks.
    """

    store = get_data_store(account)
    # Asked of the write itself, so two fetches racing to cache a message can't both skip indexing.
    try:
        new_ids = store.set_many(Entity.EMAIL, items=messages)
    except ValueError:
        # One message past the store's size kept every read of its batch from caching anything, and
        # failing, every time (B21): it is left out and served uncached.
        storable = {}
        for id, message in messages.items():
            try:
                store._serialize(message)
                storable[id] = message
            except ValueError:
                log_mail_error(_("A message too large to cache was left uncached"), f"{account}|{id}")
        new_ids = store.set_many(Entity.EMAIL, items=storable)
        messages = storable

    new_messages = {id: message for id, message in messages.items() if id in new_ids}
    if not new_messages:
        return

    # Never let indexing break caching.
    try:
        evicted = {
            id for id, held in store.get_many(Entity.EVICTED_EMAIL, list(new_messages)).items() if held
        }
        own_addresses = set(get_account_emails(account))
        addresses = _new_message_addresses(new_messages, evicted, own_addresses)
        get_email_address_index(account).index_addresses(addresses)
        if evicted:
            store.delete_many(Entity.EVICTED_EMAIL, keys=list(evicted))
    except Exception:
        log_mail_error(
            _("Failed to index message addresses for search"), frappe.get_traceback(with_context=True)
        )
        # The copies stay cached and the indexing is owed, done again in the background: dropped,
        # every read under the same contention fetched them again and failed again (B22).
        try:
            store.set_many(Entity.INDEX_OWED, dict.fromkeys(new_ids, True))
            enqueue_job(
                "suite.mail.doctype.mail_message.mail_message.index_owed",
                job_id=f"mail-index-owed:{account}",
                deduplicate=True,
                queue="short",
                account=account,
            )
        except Exception:
            log_mail_error(
                _("Failed to owe the indexing of messages"), frappe.get_traceback(with_context=True)
            )
            with suppress(Exception):
                rebuild_email_address_index(account)


def index_owed(account: str) -> None:
    """Index the addresses of the cached messages whose indexing failed (see _cache_messages)."""

    store = get_data_store(account)
    owed = list(store.scan(Entity.INDEX_OWED))
    if not owed:
        return
    held = {id: message for id, message in store.get_many(Entity.EMAIL, owed).items() if message}
    get_email_address_index(account).index_addresses(
        _message_addresses(list(held.values()), set(get_account_emails(account)))
    )
    store.delete_many(Entity.INDEX_OWED, owed)


# Reads that give a message's category this many tries before marking it classified regardless.
CLASSIFY_TRIES = 3


def _given_up(account: str, owed: set[str]) -> set[str]:
    """Of the messages still owed a category, those tried `CLASSIFY_TRIES` times already."""

    given_up = set()
    for id in owed:
        key = frappe.cache.make_key(f"mail:classify-tries:{account}:{id}")
        tries = frappe.cache.incr(key)
        frappe.cache.expire(key, 24 * 60 * 60)
        if tries >= CLASSIFY_TRIES:
            given_up.add(id)
    return given_up


def _epoch_key(account: str) -> str:
    return f"mail:cache-epoch:{account}"


def _may_cache(account: str, fetched_at: float) -> bool:
    """Whether a read begun at `fetched_at` may cache what it read.

    Not when the cache was emptied since it began (see _start_over), nor when it ran longer than half
    the time a change through Suite is remembered (`_WRITTEN_KEEP`): a change made at its start may be
    forgotten by its end, and the copy it read cached over it (B16).
    """

    if _now() - fetched_at > _WRITTEN_KEEP / 2:
        return False
    epoch = frappe.cache.get_value(_epoch_key(account))
    return not epoch or fetched_at > float(epoch)


# When each message was last changed through Suite: a read of the server that began before then may
# hold the message as it was, and must not cache it. Kept a minute, far longer than a read takes.
_WRITTEN_KEY = "mail:written:{}"
_WRITTEN_KEEP = 60


def _now() -> float:
    """Redis's clock, so a writer and a reader on different machines tell time alike."""

    seconds, micros = frappe.cache.time()
    return seconds + micros / 1_000_000


def _written_key(account: str, id: str) -> str:
    return frappe.cache.make_key(_WRITTEN_KEY.format(account) + f":{id}")


def _written_since(account: str, ids: list[str], since: float) -> set[str]:
    """The given messages changed through Suite at or after `since`."""

    if not ids:
        return set()
    stamps = frappe.cache.mget([_written_key(account, id) for id in ids])
    return {id for id, at in zip(ids, stamps, strict=True) if at is not None and float(at) >= since}


def _remove_cached_messages(account: str, ids: list[str], is_destroyed: bool = False) -> None:
    """Remove messages from cache for the provided IDs.

    Addresses are left in the search index on purpose: it is cumulative, and an address seen in an
    evicted message is almost always still valid elsewhere. A message gone from the server also
    loses its eviction mark, since it can never come back.
    """

    store = get_data_store(account)
    store.delete_many(Entity.EMAIL, keys=ids)
    if is_destroyed:
        store.delete_many(Entity.EVICTED_EMAIL, keys=ids)
        store.delete_many(Entity.EMAIL_PREVIEW, keys=ids)
        store.delete_many(Entity.EMAIL_REACTION, keys=ids)
    _note_written(account, ids)


def _note_written(account: str, ids: list[str]) -> None:
    """Note that these messages are being changed through Suite, as of now.

    So a read already on its way with a message as it was doesn't cache it back (see get_messages):
    a list reloading as a message is archived would otherwise keep it unarchived, one reloading as it
    is read would keep it unread. A writer notes before it writes and again after: before, for a read
    that fetched the message and has yet to cache it; after, for one that fetched it while the write
    was on its way.
    """

    if not ids:
        return
    now = _now()
    with frappe.cache.pipeline() as pipe:
        for id in ids:
            pipe.set(_written_key(account, id), now, ex=_WRITTEN_KEEP)
        pipe.execute()


def _new_message_addresses(
    messages: dict[str, dict], evicted: set[str], own_addresses: set[str]
) -> list[dict]:
    """Addresses of newly cached messages, with those back after eviction marked as refetched."""

    refetched = [message for id, message in messages.items() if id in evicted]
    fresh = [message for id, message in messages.items() if id not in evicted]
    marked = [{**address, "is_refetched": True} for address in _message_addresses(refetched, own_addresses)]
    return marked + _message_addresses(fresh, own_addresses)


def _message_addresses(messages: list[dict], own_addresses: set[str]) -> list[dict]:
    """Flatten cached messages into address dicts (sender + recipients) for the address index.

    Recipients of mail sent from one of `own_addresses` carry `last_sent_at`, the Unix time it was
    sent. Drafts don't count: nothing was sent.
    """

    addresses = []
    for message in messages:
        addresses.append({"name": message.get("from_name"), "email": message.get("from_email")})

        is_sent = not message.get("draft") and (message.get("from_email") or "").lower() in own_addresses
        sent_at = (
            {"last_sent_at": int(datetime.fromisoformat(message["sent_at"]).timestamp())} if is_sent else {}
        )
        for recipient in message.get("recipients") or []:
            addresses.append(
                {"name": recipient.get("display_name"), "email": recipient.get("email"), **sent_at}
            )

    return addresses


def _without_classification_echoes(
    account: str, client: SuiteJMAPClient, updated_ids: list[str]
) -> list[str]:
    """Returns `updated_ids` less the messages whose only change is the category this site gave them.

    Giving a message its category changes it on the server, so the write comes back through
    Email/changes like an update from anywhere else - and would evict a message cached a moment
    ago with that very category, to be fetched whole a second time, and tell every open client
    to reload for it.

    The cached copy is checked against the server rather than taken on trust: the same run of
    changes can hold a real one, such as the message being read on another device, and that
    still has to evict it. Keywords and mailboxes are all that can change on an Email.
    """

    updated_ids = list(updated_ids or [])
    echoes = classification.take_echoes(account, updated_ids) if updated_ids else set()
    cached = {id: m for id, m in _get_cached_messages(account, list(echoes)).items() if m} if echoes else {}
    if not cached:
        return updated_ids

    emails = chunked_get(
        client,
        lambda b, chunk: b.mail.email.get(ids=chunk, properties=["id", "keywords", "mailboxIds"]),
        list(cached),
    )

    def held(values: dict) -> set[str]:
        return {key for key, value in values.items() if value}

    unchanged = set()
    for email in (e.to_wire() for e in emails):
        message = cached[email["id"]]
        same_keywords = held(json.loads(message["keywords"])) == held(email["keywords"])
        same_mailboxes = {m["mailbox_id"] for m in message["mailboxes"]} == held(email["mailboxIds"])
        if same_keywords and same_mailboxes:
            unchanged.add(email["id"])

    return [id for id in updated_ids if id not in unchanged]


def _get_cached_blobs(account: str, blob_ids: list[str]) -> dict[str, bytes | None]:
    """Returns a dictionary of cached blobs for the provided blob IDs."""

    store = get_blob_store(account)
    return store.get_many(keys=blob_ids)


def _cache_blobs(account: str, blobs: dict[str, bytes]) -> None:
    """Store blobs in cache with the blob ID as the key."""

    store = get_blob_store(account)
    store.set_many(items=blobs)


class ListChanges(TypedDict):
    """What a fetch of changes found for the lists: as announced over the socket, and returned."""

    # The mailboxes new mail landed in (`new_mail_created`).
    new_mail_in: list[str]
    # Mail was read, moved or deleted elsewhere (`mail_changed`).
    changed: bool


def no_list_changes() -> ListChanges:
    return ListChanges(new_mail_in=[], changed=False)


def merge_list_changes(a: ListChanges, b: ListChanges) -> ListChanges:
    """What two fetches found between them, each mailbox named once."""

    return ListChanges(
        new_mail_in=list(dict.fromkeys([*a["new_mail_in"], *b["new_mail_in"]])),
        changed=a["changed"] or b["changed"],
    )


def _fetch_changes_lock(user: str, account: str) -> str:
    """The lock that keeps one fetch of the account's changes at a time, push or sync.

    Per account, whoever asks: the state is the account's, so two users of a shared account each
    fetching under a lock of their own read and moved the one state at once (B17).
    """

    return f"fetch_changes:{account}"


def _announce(user: str, account: str, event: str, *message) -> None:
    """Tell the open tabs of every user of the account, not only of the user whose fetch ran.

    The sync state is the account's: once one member's fetch moves it on, no other member's fetch
    sees these changes again, so a shared mailbox's other members hear them now or never.
    """

    for member in dict.fromkeys([user, *get_account_users(account)]):
        frappe.publish_realtime(event, *message, user=member)


def _start_over(user: str, account: str, server_state: str) -> ListChanges:
    """The server can't tell what changed since the stored state, so the account starts again from now.

    Waiting would not help: the server answers the same for that state every time, and the lists would
    never move again. What changed in between is unknown, so no cached message is trusted and every
    list reads again in full.
    """

    # Before the cache empties: a read already on its way holds mail as it was, and caching it after
    # would bring back the very copies just thrown out, and their old names into the index (B14).
    frappe.cache.set_value(_epoch_key(account), _now())
    get_data_store(account).delete_all(Entity.EMAIL)
    update_sync_state(account, type="email", state=server_state)
    _announce(user, account, "mail_changed")
    return ListChanges(new_mail_in=[], changed=True)


def _read_changes(client: SuiteJMAPClient, since: str) -> tuple[Any, Any, Any]:
    """One round of changes since `since`, in one round trip: the changes, the mail created read in
    full, and the keywords and folders of the mail updated (P1). No more at once than the server
    reads, so the reads that back-reference it can't be refused for size."""

    limit = client.capabilities.limits.max_objects_in_get
    with client.batch() as b:
        changes = b.mail.email.changes(since_state=since, max_changes=limit)
        created = b.mail.email.get(
            ids=changes.ref("/created"), properties=full_properties(), fetchAllBodyValues=True
        )
        updated = b.mail.email.get(ids=changes.ref("/updated"), properties=["id", "keywords", "mailboxIds"])
    return changes, created, updated


def _items_of(handle: Any) -> list[dict]:
    return [] if handle.error is not None else [item.to_wire() for item in handle.result.items]


def _patch_changed(account: str, updated: list[dict], updated_ids: list[str]) -> list[str]:
    """Patch the cached copies of the mail changed elsewhere with what it now holds, rather than drop
    them (P1); the ids of real changes, for the lists to hear of.

    A category this site gave a message comes back as a change like any other; it is no news when
    the copy held already had it. A message moved back to the Inbox from Junk or Trash without a
    category is classified again when it is next read, as one new to the Inbox is.
    """

    if not updated_ids:
        return []
    states = {email["id"]: email for email in updated}
    echoes = classification.take_echoes(account, list(updated_ids))
    # What the server didn't say it now holds can't be patched: dropped, to be read afresh.
    if unread := [id for id in updated_ids if id not in states]:
        _remove_cached_messages(account, unread)
    if not states:
        return list(updated_ids)
    mailboxes = get_cached_mailboxes(account)
    names = {mb["id"]: mb.get("name") for mb in mailboxes}
    roles = {(mb.get("role") or "").lower(): mb["id"] for mb in mailboxes}
    unchanged: set[str] = set()

    def patch(message: dict) -> None:
        email = states[message["id"]]
        before = (message["keywords"], [mb["mailbox_id"] for mb in message["mailboxes"]])
        was_binned = {roles.get("junk"), roles.get("trash")} & set(before[1])
        message.update(
            mutable_fields(account, names, email.get("keywords") or {}, email.get("mailboxIds") or {})
        )
        in_inbox = (email.get("mailboxIds") or {}).get(roles.get("inbox"))
        if was_binned and in_inbox and not classification.get_category(email.get("keywords") or {}):
            message.pop("classified", None)
        if (message["keywords"], [mb["mailbox_id"] for mb in message["mailboxes"]]) == before:
            unchanged.add(message["id"])

    patched = _patch_cached(account, list(states), patch)
    # An echo of this site's own category, on a copy that already had it, or one not held at all.
    quiet = {id for id in echoes if id in unchanged or id not in patched}
    return [id for id in updated_ids if id not in quiet]


def fetch_changes(
    user: str, account: str, email_state: str | None = None, ctx: dict | None = None
) -> ListChanges:
    """Fetch changes from the server and remove MailMessage documents from the cache.

    A failure is raised: the caller knows whether someone waits on the answer (see
    locked_fetch_changes and sync_account_changes).
    """

    found = no_list_changes()
    ctx = ctx or {}
    logger = get_push_logger(ctx)

    current_state = get_sync_state(account, type="email")

    ctx["current_state"] = current_state
    ctx["email_state"] = email_state

    if not current_state:
        # Seeded from the server's own Email state rather than the pushed one, so the stored state
        # is always one the server gave. A manual or scheduled run carries none at all.
        try:
            email_state = get_email_state(account_view(get_jmap_client(user), account))
            ctx["email_state"] = email_state
        except Exception:
            logger.error("email-sync-state-init-failed")
            raise

        if not email_state:
            logger.warning("email-sync-state-unavailable")
            return found

        logger.info("initializing-email-sync-state")
        update_sync_state(account, type="email", state=email_state)
        return found

    elif email_state == current_state:
        logger.debug("email-state-unchanged")
        return found

    try:
        logger.debug("fetching-changes-from-server")

        client = account_view(get_jmap_client(user), account)
        since = current_state
        # A long backlog comes in rounds, each as big as the server reads at once (B24).
        while True:
            fetched_at = _now()
            changes, created, updated = _read_changes(client, since)

            # A method-level failure raises here, landing in the except below — the sync state must
            # not advance past changes we never processed.
            try:
                result = changes.result
            except MethodError as e:
                # Only the server's current state, read off an empty Email/get, lets the account
                # start over.
                if e.type != "cannotCalculateChanges" or not (server_state := get_email_state(client)):
                    raise
                logger.warning("email-changes-not-calculable", new_state=server_state)
                return merge_list_changes(found, _start_over(user, account, server_state))

            if created_ids := result.created:
                logger.info("new-messages-created", count=len(created_ids))
                fetched = cache_fetched(
                    account, client, _items_of(created), fetched_at, get_cached_mailboxes(account)
                )
                if messages := [fetched[id] for id in created_ids if id in fetched]:
                    mailboxes = get_cached_mailboxes(account)
                    subscribed_mailboxes = set([m["id"] for m in mailboxes if m["isSubscribed"]])
                    logger.debug("resolved-subscribed-mailboxes", subscribed_mailboxes=subscribed_mailboxes)

                    disabled_mailboxes = set(
                        frappe.db.get_all(
                            "Mailbox Settings",
                            {"account": account, "disable_push_notification": 1},
                            pluck="mailbox_id",
                        )
                    ) | {
                        m["id"]
                        for m in mailboxes
                        if m["role"] in ["sent", "drafts", "junk", "trash", "archive"]
                    }
                    logger.debug("resolved-disabled-mailboxes", disabled_mailboxes=disabled_mailboxes)

                    notify_candidates = []
                    mailboxes_to_reload = set()
                    reactions = []

                    for message in messages:
                        # A reaction is a mark on a message rather than mail to read: no push, and read
                        # as it lands so that nothing counts it, though a chip is new on the thread.
                        if not message["draft"] and not message["seen"] and read_reactions(message):
                            reactions.append(message["id"])
                            continue

                        in_subscribed = [
                            m["mailbox_id"]
                            for m in message["mailboxes"]
                            if m["mailbox_id"] in subscribed_mailboxes
                        ]
                        # Every new message moves a list, read or not: a reply sent from another client
                        # lands in Sent and in the conversation open here, a draft saved elsewhere in Drafts.
                        mailboxes_to_reload.update(in_subscribed)

                        # Only unread mail is worth a notification, and mail from a sender nobody has
                        # decided on yet waits quietly, as it did in the Screener folder: no push until
                        # the sender is allowed.
                        if message["draft"] or message["seen"] or is_unscreened_message(message):
                            continue

                        if mailbox_id := next(
                            (m for m in in_subscribed if m not in disabled_mailboxes), None
                        ):
                            notify_candidates.append((mailbox_id, message))

                    logger.debug("computed-notify-candidates", notify_candidates_count=len(notify_candidates))

                    max_push_notifications = cint(get_config("max_push_notifications"))
                    recent_messages = notify_candidates[:max_push_notifications]

                    logger.debug(
                        "capped-notify-candidates", recent_notify_candidates_count=len(recent_messages)
                    )

                    pn = PushNotification("mail")

                    if pn.is_enabled():
                        logger.info("sending-push-notifications", count=len(recent_messages))

                        url = frappe.utils.get_url()
                        for mailbox_id, message in recent_messages:
                            pn.send_notification_to_user(
                                user,
                                message["from_name"] or message["from_email"],
                                message["subject"] or _("[No subject]"),
                                f"{url}/mail/account/{account}/mailbox/{mailbox_id}/{message['thread_id']}",
                                f"{url}/assets/suite/mail/frontend/manifest/manifest-icon-192.maskable.png",
                            )
                    else:
                        logger.debug("push-notifications-disabled")

                    if mailboxes_to_reload:
                        found["new_mail_in"] = list(mailboxes_to_reload)
                        _announce(user, account, "new_mail_created", found["new_mail_in"])

                    try:
                        # Imported here: suite.mail.reminders imports this module.
                        from suite.mail.reminders import wake_on_reply

                        wake_on_reply(account, messages)
                    except Exception:
                        # Waking early is a courtesy: the row still brings it back on time.
                        log_mail_error(
                            _("Failed to wake snoozed mail"), frappe.get_traceback(with_context=True)
                        )

                    if reactions:
                        logger.info("marking-reactions-read", count=len(reactions))
                        try_set_seen(account, reactions, True)
                        found["changed"] = True
                        _announce(user, account, "mail_changed")

            if updated_ids := _patch_changed(account, _items_of(updated), result.updated):
                logger.info("messages-updated", count=len(updated_ids))

            if destroyed_ids := result.destroyed:
                logger.info("messages-deleted", count=len(destroyed_ids))
                _remove_cached_messages(account, destroyed_ids, is_destroyed=True)

            if updated_ids or destroyed_ids:
                # Read, moved or deleted on another device: no new mail, but the lists this user has
                # open elsewhere are stale.
                found["changed"] = True
                _announce(user, account, "mail_changed")

            ctx["new_state"] = result.new_state
            logger.debug("updating-email-sync-state")
            # Only from the state this round read from: one that moved meanwhile was moved on past it
            # by another fetch, and is not taken back (B17).
            if update_sync_state(account, type="email", state=result.new_state, since=since) is False:
                logger.info("email-sync-state-moved-on")
                break

            if not result.has_more_changes:
                break
            logger.debug("more-changes-to-fetch")
            since = result.new_state

    except Exception:
        logger.error("fetch-changes-failed")
        raise

    return found


def locked_fetch_changes(
    user: str, account: str, email_state: str | None, lock_id: str, ctx: dict | None = None
) -> None:
    """Fetch changes for the specified account with a lock to prevent concurrent execution.

    A failure is logged and swallowed, as a push wants: the next push tries again.
    """

    ctx = ctx or {}
    logger = get_push_logger(ctx)

    try:
        logger.debug("starting-fetch-changes")
        fetch_changes(user, account, email_state, ctx=ctx)
    except Exception:
        log_mail_error(_("Failed to fetch changes"), frappe.get_traceback(with_context=True))
    finally:
        logger.debug("releasing-fetch-changes-lock")
        release_lock(_fetch_changes_lock(user, account), lock_id)


def sync_account_changes(user: str, account: str) -> ListChanges:
    """Fetch the account's changes now, as a push would, unless a fetch is already under way.

    Push needs the mail server to reach this site over HTTPS, and where it can't, nothing told the
    lists that mail arrived or changed elsewhere. The client asks for this while it is looked at, and
    the changes reach every open tab the way a push's do, as `new_mail_created` and `mail_changed`.
    Run in the request rather than queued: with nothing new it is one Email/changes call. What it
    found is returned too, for the tab that asked, which hears it even with its socket down.

    A failure is raised, to a caller that answers someone who can wait and ask again.
    """

    lockname = _fetch_changes_lock(user, account)
    identifier = acquire_lock(lockname, acquire_timeout=0)
    if not identifier:
        return no_list_changes()

    try:
        return fetch_changes(user, account, ctx={"source": "sync"})
    finally:
        release_lock(lockname, identifier)


def enqueue_fetch_changes(
    user: str, account: str, email_state: str | None = None, ctx: dict | None = None
) -> None:
    """Enqueue the fetch_changes job for the specified account."""

    ctx = ctx or {}
    logger = get_push_logger(ctx)

    logger.debug("enqueueing-fetch-changes")

    lockname = _fetch_changes_lock(user, account)
    identifier = acquire_lock(lockname, acquire_timeout=0)

    if not identifier:
        logger.debug("fetch-changes-lock-not-acquired")
        return

    ctx["lock_id"] = identifier

    with user_context("Administrator"):
        logger.debug("fetch-changes-lock-acquired")
        enqueue_job(
            locked_fetch_changes,
            user=user,
            account=account,
            email_state=email_state,
            lock_id=identifier,
            ctx=ctx,
            queue="short",
            enqueue_after_commit=True,
        )
