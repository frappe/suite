# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json
from email import message_from_string
from email.utils import make_msgid, parseaddr
from mimetypes import guess_type
from typing import Any, Literal
from uuid import uuid7

import frappe
from frappe import _
from frappe.core.doctype.file.file import File
from frappe.core.doctype.file.file import has_permission as has_file_permission
from frappe.core.doctype.file.utils import find_file_by_url
from frappe.model.document import Document
from frappe.query_builder import Case, Order
from frappe.utils import (
    add_to_date,
    cint,
    create_batch,
    get_datetime,
    get_datetime_str,
    get_user_display_id,
    now,
    now_datetime,
    time_diff_in_seconds,
)
from jmap import CreationRef, MethodError
from jmap.capabilities.mail import check_attachment_size
from jmap.core.errors import CapabilityFieldError

from suite.mail.doctype.mail_queue.payload import (
    Address,
    Attachments,
    Headers,
    Recipient,
    Recipients,
    to_json,
)
from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user
from suite.mail.jmap import (
    MailAccountRefusedError,
    SuiteJMAPClient,
    account_session,
    build_email_draft,
    build_submission_envelope,
    check_delayed_send,
    get_identities,
    get_identity_id_by_email,
    get_mail_capability,
    get_mailbox_id_by_role,
    get_max_delayed_send,
    never_applied,
)
from suite.mail.utils import get_config, log_mail_error
from suite.mail.utils.delivery_status import is_suppressed_reply
from suite.mail.utils.dt import parsedate_to_datetime
from suite.mail.utils.html_to_text import html_to_text, to_flowed
from suite.mail.utils.quoted_content import unlink_lookalike_links
from suite.mail.utils.user import is_jmap_configured
from suite.utils.permissions import OwnerFromUser
from suite.utils.user import is_administrator
from suite.utils.validation import JSONList, parse

_UNCONFIRMED = "unconfirmed"
_UNPROCESSED = "unprocessed"
_ACCOUNT_REFUSED = "accountRefused"
MIN_HOLD_SECONDS = 2
RATE_LIMIT_MINUTES = 1

PROCESSING_FIELDS = (
    "status",
    "queued_at",
    "retries",
    "next_retry_after",
    "drafted_at",
    "submitted_at",
    "cancelled_at",
    "blob_id",
    "thread_id",
    "mailbox_id",
    "submission_id",
    "size",
    "refused_recipients",
    "_response",
    "error_log",
)

ALREADY_SENT = ("Drafted", "Submitted")


class MailQueue(OwnerFromUser, Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        _response: DF.JSON | None
        account: DF.Link
        attachments: DF.JSON | None
        blob_id: DF.Data | None
        cancelled_at: DF.Datetime | None
        delivery_mode: DF.Literal["Immediate", "Enqueue", "Batch"]
        destroy_after_submit: DF.Check
        drafted_at: DF.Datetime | None
        error_log: DF.Code | None
        forwarded_from_id: DF.Data | None
        from_email: DF.Data | None
        from_ip: DF.Data | None
        from_name: DF.Data | None
        headers: DF.JSON | None
        html_body: DF.Code | None
        id: DF.Data | None
        in_reply_to: DF.Data | None
        in_reply_to_id: DF.Data | None
        mailbox_id: DF.Data | None
        max_retries: DF.Int
        message_id: DF.Data | None
        newsletter: DF.Check
        next_retry_after: DF.Datetime | None
        priority: DF.Literal["", "Low", "Normal", "High"]
        queued_at: DF.Datetime | None
        raw_message: DF.Code | None
        reaction: DF.Data | None
        recipients: DF.JSON | None
        refused_recipients: DF.JSON | None
        reply_to: DF.JSON | None
        retries: DF.Int
        save_as_draft: DF.Check
        send_at: DF.Datetime | None
        sent_at: DF.Datetime | None
        size: DF.Int
        status: DF.Literal[
            "",
            "Pending",
            "Queued",
            "Failed",
            "Drafted",
            "Failed to Draft",
            "Submitted",
            "Failed to Submit",
        ]
        subject: DF.SmallText | None
        submission_id: DF.Data | None
        submitted_at: DF.Datetime | None
        text_body: DF.Code | None
        thread_id: DF.Data | None
        user: DF.Link
        via_api: DF.Check
    # end: auto-generated types

    @staticmethod
    def clear_old_logs(days: int = 3) -> None:
        MQ = frappe.qb.DocType("Mail Queue")
        cutoff = get_datetime(add_to_date(now(), days=-days))
        (
            frappe.qb.from_(MQ)
            .where((MQ.status.isin(["Drafted", "Submitted"])) & (MQ.creation < cutoff))
            .delete()
        ).run()

    @staticmethod
    def _get_file(
        name: str | None = None,
        file_url: str | None = None,
        user: str | None = None,
        check_permission: bool = True,
    ) -> File:
        """Returns the File document for the given name or file URL."""

        if not name and not file_url:
            frappe.throw(_("Either name or file URL is required."))

        file = None
        if name:
            file = frappe.get_doc("File", name)
        elif file_url:
            file = find_file_by_url(file_url)

        if not file:
            frappe.throw(_("File <code>{0}</code> not found.").format(name or file_url))

        if check_permission:
            if not has_file_permission(file, "read", user=user):
                frappe.throw(
                    _("User {0} do not have permission to access the file <code>{1}</code>.").format(
                        frappe.bold(get_user_display_id(user)), name or file_url
                    )
                )

        return file

    @staticmethod
    def _create(do_not_save: bool = False, **kwargs) -> MailQueue:
        """Create a new MailQueue document."""

        kwargs = frappe._dict(kwargs)

        doc = frappe.new_doc("Mail Queue")
        doc.user = kwargs.user
        doc.account = kwargs.account
        doc.from_name = kwargs.from_name
        doc.from_email = kwargs.from_email
        doc.subject = kwargs.subject

        for field in ["reply_to", "headers", "recipients", "attachments"]:
            if kwargs.get(field):
                setattr(doc, field, json.dumps(kwargs[field]))

        doc.html_body = unlink_lookalike_links(kwargs.html_body)
        doc.text_body = (
            to_flowed(kwargs.text_body) if kwargs.text_body else html_to_text(doc.html_body, flowed=True)
        ) or None
        doc.reaction = kwargs.reaction
        doc.forwarded_from_id = kwargs.forwarded_from_id
        doc.message_id = kwargs.message_id
        doc.id = kwargs.id
        doc.via_api = cint(kwargs.via_api)
        doc.newsletter = cint(kwargs.newsletter)
        doc.priority = kwargs.priority
        doc.sent_at = kwargs.sent_at
        doc.send_at = kwargs.send_at
        doc.in_reply_to = kwargs.in_reply_to
        doc.in_reply_to_id = kwargs.in_reply_to_id
        doc.save_as_draft = cint(kwargs.save_as_draft)
        doc.destroy_after_submit = cint(kwargs.destroy_after_submit)
        doc.delivery_mode = kwargs.delivery_mode or "Immediate"
        doc.raw_message = kwargs.raw_message

        if not do_not_save:
            if frappe.flags.read_only:
                if not doc.name:
                    doc.set_new_name()

                doc.delivery_mode = "Immediate"
                doc.validate()
                doc._process()

                if doc.status in ["Failed", "Failed to Draft", "Failed to Submit"]:
                    error_message = doc.error_message or "Request Failed"
                    frappe.throw(error_message)
            else:
                doc.insert()

        return doc

    @property
    def _priority(self) -> int:
        """Returns the MT-Priority value based on the priority field."""

        mt_priority_map = {
            "Low": -4,
            "Normal": 0,
            "High": 4,
        }
        return mt_priority_map.get(self.priority, 0)

    @property
    def _hold_until(self) -> int | None:
        """The RFC 4865 HOLDUNTIL value (epoch seconds), or None when not scheduled or when Send At
        is no longer at least `MIN_HOLD_SECONDS` ahead.

        The server refuses a HOLDUNTIL in the past, so a retry or slow attempt that reaches it after
        Send At is sent straight away instead of failing on every attempt.
        """

        if not self.send_at:
            return None

        send_at = get_datetime(self.send_at)
        if send_at <= add_to_date(now_datetime(), seconds=MIN_HOLD_SECONDS):
            return None

        from suite.utils.dt import convert_to_utc

        return int(convert_to_utc(send_at).timestamp())

    @property
    def identity(self) -> dict:
        """Returns the identity used to send the email."""

        identity = {}

        if self.from_email:
            with account_session(self.account, self.user):
                identities = get_identities(self.account)
            for i in identities:
                if self.from_email.lower() == i.get("email").lower():
                    identity = i
                    break

        return identity

    @property
    def _recipients(self) -> list[Recipient]:
        """The recipients as parsed from the JSON field."""

        return parse(Recipients, json_loads(self.recipients, default=[]), "recipients")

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
    def received_after(self) -> float:
        """Returns the time difference in seconds between creation and sent time."""

        if self.sent_at and self.creation:
            time_diff = time_diff_in_seconds(self.creation, self.sent_at)
            if time_diff > 0:
                return time_diff

        return 0.0

    @property
    def queued_after(self) -> float:
        """Returns the time difference in seconds between queued and creation time."""

        return time_diff_in_seconds(self.queued_at, self.creation) if self.queued_at else 0.0

    @property
    def drafted_after(self) -> float:
        """Returns the time difference in seconds between drafted and creation time."""

        return time_diff_in_seconds(self.drafted_at, self.creation) if self.drafted_at else 0.0

    @property
    def submitted_after(self) -> float:
        """Returns the time difference in seconds between submitted and creation time."""

        return time_diff_in_seconds(self.submitted_at, self.creation) if self.submitted_at else 0.0

    @property
    def message(self) -> str | None:
        """Returns the message content if available."""

        from suite.mail.doctype.mail_message.mail_message import _get_cached_blobs

        if self.blob_id:
            blobs = _get_cached_blobs(self.account, [self.blob_id])
            if content := blobs.get(self.blob_id):
                return content.decode("utf-8")

    @property
    def is_rate_limited(self) -> bool:
        """Whether the server refused the submission only because the sender is over its per-minute
        limit, a refusal that lifts on its own."""

        if self.status != "Failed to Submit":
            return False

        response = json_loads(self._response, default={})
        return _is_rate_limit(_refusal(response.get("submit"), f"submit-{self.name}"))

    @property
    def refusals(self) -> list[dict]:
        """The recipients the server refused when it took the submission: each one's email, SMTP
        reply, and whether the address is suppressed after a hard bounce."""

        return [
            {**recipient, "suppressed": is_suppressed_reply(recipient["smtp_reply"])}
            for recipient in json_loads(self.refused_recipients, default=[])
        ]

    @property
    def response(self) -> str | None:
        """Returns the indented JSON response."""

        _response = json_loads(self._response)
        return json.dumps(_response, indent=4) if _response else None

    @property
    def error_message(self) -> str | None:
        """Returns the error message."""

        if not self._response or self.status not in ["Failed", "Failed to Draft", "Failed to Submit"]:
            return None

        response = json_loads(self._response)

        data = None
        if "methodResponses" in response:
            if self.status == "Failed to Draft":
                data = response["methodResponses"][0][1].get("notCreated", {}).get(f"draft-{self.name}")
            elif self.status == "Failed to Submit":
                data = response["methodResponses"][-1][1].get("notCreated", {}).get(f"submit-{self.name}")
        elif self.status == "Failed to Draft":
            data = _refusal(response.get("draft"), f"draft-{self.name}")
        elif self.status == "Failed to Submit":
            data = _refusal(response.get("submit"), f"submit-{self.name}")
        else:
            data = (
                response.get("error")
                or (response.get("submit") or {}).get("error")
                or (response.get("draft") or {}).get("error")
            )

        if data and data.get("type") == _UNCONFIRMED:
            return _(
                "The mail server did not confirm this mail. It may have been saved or sent: check "
                "the mailbox before sending it again."
            )

        if data and data.get("type") == _ACCOUNT_REFUSED:
            return _("Mail is turned off for your account. Contact your administrator.")

        if data and data.get("type") == _UNPROCESSED:
            return _(
                "The mail server answered, but its answer could not be processed. The mail may "
                "have been saved or sent: check the mailbox before sending it again."
            )

        if data:
            message = data["type"]

            if data.get("description"):
                message += f": {data['description']}"

            if data.get("properties"):
                message += f" ({', '.join(data['properties'])})"

            return message

    def autoname(self) -> None:
        self.name = str(uuid7())

    def validate(self) -> None:
        if self.is_new():
            self.clear_processing_fields()
            self.validate_status()
            self.validate_account()
            self.validate_raw_message()
            self.validate_from_email()
            self.validate_from_name()
            self.validate_send_at_window()
            self.validate_destroy_after_submit()
            self.validate_delivery_mode()
            self.validate_reply_to()
            self.validate_headers()
            self.validate_recipients()
            self.validate_attachments()
            self.validate_message_id()
            self.validate_from_ip()
            self.validate_sent_at()
            self.validate_priority()
            self.validate_in_reply_to()
            self.validate_in_reply_to_id()
            self.validate_forwarded_in_reply_to()

    def after_insert(self) -> None:
        if self.delivery_mode == "Immediate":
            self._process()
        elif self.delivery_mode == "Enqueue":
            frappe.enqueue_doc(self.doctype, self.name, "_process", queue="short", enqueue_after_commit=True)

    def clear_processing_fields(self) -> None:
        """Clears what only processing records. `id` stays: on a new row it names the draft this
        mail replaces."""

        for fieldname in PROCESSING_FIELDS:
            self.set(fieldname, None)

    def validate_status(self) -> None:
        """Validates the status."""

        if self.delivery_mode == "Immediate":
            self.status = None
            self.queued_at = None
        elif self.delivery_mode == "Enqueue":
            self.status = "Queued"
            self.queued_at = now()
        elif self.delivery_mode == "Batch":
            self.status = "Pending"
            self.queued_at = None

    def validate_account(self) -> None:
        """Validates the JMAP account."""

        if not is_jmap_configured(self.user):
            frappe.throw(
                _("User {0} does not have JMAP settings configured.").format(
                    frappe.bold(get_user_display_id(self.user))
                ),
                frappe.PermissionError,
            )

        is_jmap_account_belongs_to_user(self.account, self.user, raise_exception=True)

    def validate_raw_message(self) -> None:
        """Validates the raw message."""

        if not self.raw_message:
            return

        self.from_name = None
        self.from_email = None
        self.subject = None
        self.reply_to = None
        self.headers = None
        self.html_body = None
        self.text_body = None
        self.attachments = None
        self.message_id = None
        self.sent_at = None
        self.in_reply_to = None

        message = message_from_string(self.raw_message)
        if from_header := message.get("From"):
            self.from_name, self.from_email = parseaddr(from_header)

        if message_id := message.get("Message-ID"):
            self.message_id = message_id.strip("<>")

        if not json_loads(self.recipients):
            recipients = []
            for rcpt_type in ["To", "Cc", "Bcc"]:
                if _rcpt := message.get(rcpt_type):
                    for rcpt in _rcpt.split(","):
                        display_name, email = parseaddr(rcpt)
                        if email:
                            recipients.append(
                                {"type": rcpt_type, "display_name": display_name, "email": email}
                            )

            self.recipients = json.dumps(recipients)

        if date_header := message.get("Date"):
            self.sent_at = get_datetime_str(parsedate_to_datetime(date_header))
        if in_reply_to := message.get("In-Reply-To"):
            self.in_reply_to = in_reply_to.strip("<>")

    def validate_from_email(self) -> None:
        """Validates the from email."""

        if self.from_email:
            if not self.identity:
                frappe.throw(
                    _(
                        "The From Email {0} is not a valid identity. Please add it as an identity or use a different email address."
                    ).format(self.from_email)
                )
        else:
            frappe.throw(_("From Email is required."))

    def validate_from_name(self) -> None:
        """Validates the from name."""

        self.from_name = self.from_name or self.identity["_name"]

    def validate_send_at_window(self) -> None:
        """Validates the scheduled delivery time (FUTURERELEASE)."""

        if not self.send_at:
            return

        if self.save_as_draft:
            frappe.throw(_("Cannot schedule an email that is being saved as a draft."))

        if self.destroy_after_submit:
            frappe.throw(_("Cannot schedule an email that is set to be destroyed after submission."))

        self.send_at = get_datetime_str(get_datetime(self.send_at))
        if get_datetime(self.send_at) <= now_datetime():
            frappe.throw(_("Send At must be in the future."))

        max_delay = 2_592_000
        try:
            with account_session(self.account, self.user) as client:
                max_delay = get_max_delayed_send(client, self.account)
        except Exception:
            pass

        check_delayed_send(time_diff_in_seconds(self.send_at, now()), max_delay)

    def validate_destroy_after_submit(self) -> None:
        """Validates the destroy after submit setting."""

        if self.save_as_draft or self.destroy_after_submit:
            return

        if self.send_at:
            return

        if self.newsletter:
            if frappe.db.get_value("JMAP Account", self.account, "destroy_newsletter_after_submit"):
                self.destroy_after_submit = 1
        elif frappe.db.get_value("JMAP Account", self.account, "destroy_email_after_submit"):
            self.destroy_after_submit = 1

    def validate_delivery_mode(self) -> None:
        """Validates the delivery mode."""

        if self.delivery_mode:
            if self.delivery_mode not in ["Immediate", "Enqueue", "Batch"]:
                frappe.throw(_("Invalid delivery mode: {0}").format(self.delivery_mode))
        else:
            self.delivery_mode = "Immediate"

    def validate_reply_to(self) -> None:
        """Validates the reply to, falling back to the identity's."""

        if self.raw_message:
            return

        reply_to = json_loads(self.reply_to) or self.identity["reply_to"] or []
        self.reply_to = to_json(parse(list[Address], reply_to, "reply_to"))

    def validate_headers(self) -> None:
        """Validates the headers: only custom ones may be added."""

        self.headers = json.dumps(parse(Headers, json_loads(self.headers, default={}), "headers"))

    def validate_recipients(self) -> None:
        """Validates the recipients."""

        recipients = self._recipients
        if not recipients and not self.save_as_draft:
            frappe.throw(_("Please add at least one recipient."))

        self.recipients = to_json(recipients)

    def validate_attachments(self) -> None:
        """Validates the attachments, and that the sender may read every private file among them."""

        user = self.user if is_administrator(frappe.session.user) else frappe.session.user

        attachments = parse(Attachments, json_loads(self.attachments, default=[]), "attachments")
        octets: int | None = 0
        for attachment in attachments:
            if attachment.blob_id:
                size = attachment.size
            else:
                file = MailQueue._get_file(
                    file_url=attachment.file_url, user=user, check_permission=attachment.is_private_file
                )
                size = file.file_size
            octets = None if octets is None or size is None else octets + size

        if octets:
            try:
                with account_session(self.account, self.user) as client:
                    check_attachment_size(octets, get_mail_capability(client, self.account))
            except CapabilityFieldError as e:
                frappe.throw(
                    _("The attachments come to {0}, and this mail server allows {1} per email.").format(
                        _megabytes(e.requested), _megabytes(e.advertised)
                    )
                )
            except Exception:
                pass

        self.attachments = to_json(attachments)

    def validate_message_id(self) -> None:
        """Validates the message ID."""

        if not self.message_id:
            self.message_id = make_msgid(domain=self.from_email.split("@")[-1]).strip("<>")

    def validate_from_ip(self) -> None:
        """Validates the from IP address."""

        self.from_ip = frappe.local.request_ip

    def validate_sent_at(self) -> None:
        """Validates the sent at date."""

        self.sent_at = self.sent_at or now()

    def validate_priority(self) -> None:
        """Validates the priority."""

        if self.priority:
            return

        if self.newsletter:
            self.priority = "Low"
        elif self.received_after <= 5:
            self.priority = "High"
        else:
            self.priority = "Normal"

    def validate_in_reply_to(self) -> None:
        """Validates the In Reply To (Message ID)."""

        if self.in_reply_to:
            self.in_reply_to = self.in_reply_to.strip("<>")

    def validate_in_reply_to_id(self) -> None:
        """Validates the In Reply To ID, the message marked answered once this one is sent. A
        reaction leaves it unset: it answers nothing."""

        if self.in_reply_to and not self.in_reply_to_id and not self.reaction:
            try:
                with account_session(self.account, self.user) as client, client.batch() as b:
                    h = b.mail.email.query(
                        filter={"header": ["Message-ID", self.in_reply_to]},
                        sort=[{"property": "receivedAt", "isAscending": False}],
                        limit=50,
                        calculate_total=True,
                    )
                if ids := h.result.ids:
                    self.in_reply_to_id = ids[0]
            except Exception:
                self.in_reply_to_id = None
                log_mail_error(_("Failed to fetch In Reply To ID"), frappe.get_traceback(with_context=True))

    def validate_forwarded_in_reply_to(self) -> None:
        """Threads a forwarded email with the original.

        When the account has "Keep Forwarded Email In Thread" enabled, sets the
        In-Reply-To (Message-ID) of the forwarded email to the original's Message-ID
        so the mail server assigns it the same thread as the original. The
        In-Reply-To ID is intentionally left untouched: a forward should mark the
        original as ``$forwarded`` (via ``forwarded_from_id``), not ``$answered``.
        """

        if not self.forwarded_from_id or self.in_reply_to:
            return

        if not frappe.db.get_value("JMAP Account", self.account, "keep_forwarded_email_in_thread"):
            return

        try:
            with account_session(self.account, self.user) as client, client.batch() as b:
                h = b.mail.email.get(ids=[self.forwarded_from_id], properties=["messageId"])
            emails = [e.to_wire() for e in h.result.items]
            if emails and (message_ids := emails[0].get("messageId")):
                self.in_reply_to = message_ids[0].strip("<>")
        except Exception:
            log_mail_error(
                _("Failed to fetch forwarded email Message-ID"), frappe.get_traceback(with_context=True)
            )

    @frappe.whitelist(methods=["POST"])
    def retry(self) -> None:
        """Retries Create, Update or Submit the Email."""

        frappe.only_for("System Manager")

        if self.status not in ["Failed", "Failed to Draft", "Failed to Submit"]:
            frappe.throw(_("Cannot retry a mail with status {0}").format(self.status))

        self._process()

    @frappe.whitelist()
    def get_mime_message(self) -> str:
        """Returns the MIME message content."""

        if not self.blob_id:
            frappe.throw(_("Email does not have a blob ID."))

        from suite.mail.doctype.mail_message.mail_message import fetch_blob

        return fetch_blob(self.account, self.blob_id).decode("utf-8")

    def _destroy_replaced_draft(self, client, replaced) -> None:
        """Destroys the draft this row replaces, once the replacement exists. `replaced` is the
        answer to reading it, and a message that is not a draft is left alone.

        Asked in the same call, the server destroyed it even when it refused the replacement, and
        the user's draft was gone. A copy a failed destroy leaves behind is only logged.

        It leaves the cache too, so a composer still holding this id is told the draft is gone, and
        does not make a second one from the cached copy.
        """

        from suite.mail.doctype.mail_message.mail_message import _remove_cached_messages

        try:
            for email in replaced.result.items:
                if not (email.to_wire().get("keywords") or {}).get("$draft"):
                    raise ValueError(f"{self.id} is not a draft")
                with client.batch() as b:
                    destroyed = b.mail.email.set(destroy=[self.id])
                refusal = destroyed.result.not_destroyed.get(self.id)
                if refusal and refusal.get("type") != "notFound":
                    raise ValueError(refusal)
            _remove_cached_messages(self.account, [self.id], is_destroyed=True)
        except Exception:
            log_mail_error(f"Mail Queue: could not destroy replaced draft {self.id}", frappe.get_traceback())
        else:
            self._forget_cached(self.id)

    def _forget_cached(self, id: str) -> None:
        """Drops the cache's copy of a message this row has changed on the server.

        The cache keeps a message until it is told otherwise, and nothing else tells it of these
        two: a draft that was replaced is gone, and a mail that was sent was a draft on the server
        until its submission was taken - a read of its thread in that moment cached it as one, and
        the thread went on showing a composer over a mail that had gone out. A read still on its
        way with the draft does not cache it either (see `_note_written`).

        A failure here is logged, and never the reason a mail that was sent reads as failed.
        """

        from suite.mail.doctype.mail_message.mail_message import _remove_cached_messages

        try:
            _remove_cached_messages(self.account, [id])
        except Exception:
            log_mail_error(f"Mail Queue: could not drop the cached copy of {id}", frappe.get_traceback())

    def _get_refused_recipients(self, client, submission_id: str) -> list[dict]:
        """The recipients the server refused while it took submission `submission_id`, each with
        its SMTP reply.

        A recipient refused at RCPT TO, such as an address suppressed after a hard bounce, does
        not fail the submission and gets no bounce: it shows only in the submission's
        deliveryStatus, which the answer to EmailSubmission/set leaves out. A failure to read it
        is logged, and never the reason a mail that was sent reads as failed.
        """

        try:
            with client.batch() as b:
                h = b.submission.email_submission.get(ids=[submission_id], properties=["deliveryStatus"])
            submissions = [s.to_wire() for s in h.result.items]
        except Exception:
            log_mail_error(
                f"Mail Queue: could not read the delivery status of {submission_id}", frappe.get_traceback()
            )
            return []

        delivery = (submissions[0].get("deliveryStatus") if submissions else None) or {}
        return [
            {"email": email, "smtp_reply": status.get("smtpReply") or ""}
            for email, status in delivery.items()
            if status.get("delivered") == "no"
        ]

    def _process(self) -> None:
        """Create, Update or Submit the Email, with the login of the row's own user.

        The row is held until the outcome is saved, so when a worker runs the job twice the second
        run waits here, then finds the email already with the server and sends nothing.
        """

        if frappe.db.get_value(self.doctype, self.name, "status", for_update=True) in ALREADY_SENT:
            return

        try:
            with account_session(self.account, self.user) as client:
                outcome = self._deliver(client)
        except Exception as e:
            outcome = self._not_sent(e)

        if frappe.flags.read_only:
            for key, value in outcome.items():
                setattr(self, key, value)
        else:
            self._db_set(notify=True, **outcome)

    def _not_sent(self, error: Exception) -> dict[str, Any]:
        """What to record when `error` came before anything was asked of the server: a retry."""

        retries = cint(self.retries) + 1
        refused = isinstance(error, MailAccountRefusedError)
        return {
            "status": "Failed",
            "error_log": frappe.get_traceback(with_context=True),
            "_response": json.dumps({"error": {"type": _ACCOUNT_REFUSED}}) if refused else None,
            "retries": retries,
            "next_retry_after": get_next_retry_after(retries),
        }

    def _deliver(self, client: SuiteJMAPClient) -> dict[str, Any]:
        """Asks the server to draft or submit the email, and returns what to record of it."""

        kwargs: dict[str, Any] = {}
        draft_ref = f"draft-{self.name}"
        submit_ref = f"submit-{self.name}"
        dispatched = answered = False
        submit_created = None

        try:
            draft_mailbox_id = get_mailbox_id_by_role(
                self.account, "drafts", create_if_not_exists=True, raise_exception=True
            )
            sent_mailbox_id = get_mailbox_id_by_role(
                self.account, "sent", create_if_not_exists=True, raise_exception=True
            )

            headers: list[dict] = []
            reply_to: list[dict] = []
            attachments: list[dict] = []
            raw_blob_id = None

            if self.raw_message:
                blob = client.upload(self.raw_message.encode("utf-8"), content_type="message/rfc822")
                raw_blob_id = str(blob.blob_id)
            else:
                headers = [
                    {"name": key, "value": value}
                    for key, value in parse(Headers, json_loads(self.headers, default={}), "headers").items()
                ]
                reply_to = [
                    address.to_jmap()
                    for address in parse(list[Address], json_loads(self.reply_to, default=[]), "reply_to")
                ]

                _attachments = parse(Attachments, json_loads(self.attachments, default=[]), "attachments")
                for a in _attachments:
                    if not a.blob_id:
                        file = MailQueue._get_file(file_url=a.file_url, check_permission=False)
                        content = file.get_content()
                        if isinstance(content, str):
                            content = content.encode("utf-8")
                        blob = client.upload(content, content_type=guess_type(file.file_name)[0])
                        a.type, a.size, a.blob_id = blob.type, blob.size, str(blob.blob_id)

                kwargs["attachments"] = to_json(_attachments)
                attachments = [a.to_jmap() for a in _attachments]

            recipients = [r.to_jmap() for r in self._recipients]

            replaced_h = None
            with client.batch() as b:
                if self.id:
                    replaced_h = b.mail.email.get(ids=[self.id], properties=["keywords"])

                if self.raw_message:
                    draft_h = b.mail.email.import_(
                        emails={
                            draft_ref: {
                                "blobId": raw_blob_id,
                                "mailboxIds": {draft_mailbox_id: True},
                                "keywords": {"$draft": True, "$seen": True},
                            }
                        }
                    )
                else:
                    draft = build_email_draft(
                        from_email=self.from_email,
                        recipients=recipients,
                        draft_mailbox_id=draft_mailbox_id,
                        queue_name=self.name,
                        from_name=self.from_name,
                        subject=self.subject,
                        sent_at=self.sent_at,
                        message_id=self.message_id,
                        reply_to=reply_to,
                        in_reply_to=self.in_reply_to,
                        headers=headers,
                        text_body=self.text_body,
                        html_body=self.html_body,
                        attachments=attachments,
                        reaction=self.reaction,
                    )
                    draft_h = b.mail.email.set(create={draft_ref: draft})

                submit_h = None
                if not self.save_as_draft:
                    identity_id = get_identity_id_by_email(
                        self.account, self.from_email, raise_exception=True
                    )

                    on_success = {}
                    if self.destroy_after_submit:
                        on_success["onSuccessDestroyEmail"] = [f"#{submit_ref}"]
                    else:
                        on_success["onSuccessUpdateEmail"] = {
                            f"#{submit_ref}": {
                                f"mailboxIds/{draft_mailbox_id}": None,
                                f"mailboxIds/{sent_mailbox_id}": True,
                                "keywords/$draft": None,
                                "keywords/$seen": True,
                            }
                        }

                    for target_id, keyword in [
                        (self.forwarded_from_id, "$forwarded"),
                        (self.in_reply_to_id, "$answered"),
                    ]:
                        if target_id:
                            on_success.setdefault("onSuccessUpdateEmail", {}).setdefault(target_id, {})[
                                f"keywords/{keyword}"
                            ] = True

                    submit_h = b.submission.email_submission.set(
                        create={
                            submit_ref: {
                                "identityId": identity_id,
                                "emailId": CreationRef(draft_ref),
                                "envelope": build_submission_envelope(
                                    from_email=self.from_email,
                                    rcpt_emails={r["email"] for r in recipients},
                                    envelope_id=self.name,
                                    priority=self._priority,
                                    hold_until=self._hold_until,
                                ),
                            }
                        },
                        **on_success,
                    )

                dispatched = True

            answered = True
            response_payload: dict[str, Any] = {}

            maybe_applied = False
            draft_created = draft_error = None
            try:
                draft_result = draft_h.result
            except MethodError as e:
                draft_error = {"type": e.type, **e.arguments}
                response_payload["draft"] = {"error": draft_error}
                maybe_applied = not never_applied(e)
            else:
                created_map = {k: v.to_wire() for k, v in draft_result.created.items()}
                not_created = draft_result.not_created

                response_payload["draft"] = {"created": created_map, "notCreated": not_created}
                draft_created = created_map.get(draft_ref)
                draft_error = not_created.get(draft_ref)

            submit_created = submit_error = None
            if submit_h is not None:
                try:
                    submit_result = submit_h.result
                except MethodError as e:
                    submit_error = {"type": e.type, **e.arguments}
                    response_payload["submit"] = {"error": submit_error}
                    maybe_applied = maybe_applied or not never_applied(e)
                else:
                    created_map = {k: v.to_wire() for k, v in submit_result.created.items()}
                    response_payload["submit"] = {
                        "created": created_map,
                        "notCreated": submit_result.not_created,
                    }
                    submit_created = created_map.get(submit_ref)
                    submit_error = submit_result.not_created.get(submit_ref)

            kwargs.update({"status": "Failed", "_response": json.dumps(response_payload)})
            if draft_created:
                kwargs.update(
                    {
                        "status": "Drafted",
                        "id": draft_created["id"],
                        "blob_id": draft_created.get("blobId"),
                        "size": draft_created.get("size"),
                        "drafted_at": now(),
                        "thread_id": draft_created.get("threadId"),
                        "mailbox_id": draft_mailbox_id,
                    }
                )
            elif draft_error:
                retries = cint(self.retries) + 1
                kwargs.update(
                    {
                        "status": "Failed to Draft",
                        "retries": retries,
                        "next_retry_after": get_next_retry_after(retries),
                    }
                )

            if submit_h is not None:
                if submit_created:
                    kwargs.update(
                        {
                            "submission_id": submit_created["id"],
                            "mailbox_id": sent_mailbox_id,
                            "status": "Submitted",
                            "submitted_at": now(),
                            "retries": cint(self.retries),
                            "next_retry_after": None,
                        }
                    )
                elif submit_error and not draft_error:
                    if _is_rate_limit(submit_error):
                        retries = cint(self.retries)
                        next_retry_after = add_to_date(now(), minutes=RATE_LIMIT_MINUTES)
                    else:
                        retries = cint(self.retries) + 1
                        next_retry_after = get_next_retry_after(retries)
                    kwargs.update(
                        {
                            "status": "Failed to Submit",
                            "retries": retries,
                            "next_retry_after": next_retry_after,
                        }
                    )

            if maybe_applied and not submit_created:
                kwargs.update({"status": "Failed", "retries": cint(self.retries), "next_retry_after": None})

            if replaced_h is not None and draft_created:
                self._destroy_replaced_draft(client, replaced_h)

            if submit_created and draft_created:
                self._forget_cached(draft_created["id"])

            if submit_created and (refused := self._get_refused_recipients(client, submit_created["id"])):
                kwargs["refused_recipients"] = json.dumps(refused)
        except Exception as e:
            kwargs.update({"status": "Failed", "error_log": frappe.get_traceback(with_context=True)})
            if answered:
                log_mail_error("Mail Queue: failed to process the answer", kwargs["error_log"])
                kwargs.update({"retries": cint(self.retries), "next_retry_after": None})
                if submit_created:
                    kwargs.update(
                        {
                            "status": "Submitted",
                            "submission_id": submit_created["id"],
                            "mailbox_id": sent_mailbox_id,
                            "submitted_at": now(),
                        }
                    )
                else:
                    kwargs["_response"] = json.dumps({"error": {"type": _UNPROCESSED}})
            elif dispatched and not never_applied(e):
                kwargs.update(
                    {
                        "_response": json.dumps({"error": {"type": _UNCONFIRMED}}),
                        "retries": cint(self.retries),
                        "next_retry_after": None,
                    }
                )
            else:
                kwargs.update(self._not_sent(e))

        return kwargs

    def _get_recipients(self, type: Literal["To", "Cc", "Bcc"] | None = None) -> list[dict[str, str | None]]:
        """Returns the recipients."""

        return [
            {"name": r.display_name, "email": r.email} for r in self._recipients if not type or r.type == type
        ]

    def _db_set(
        self,
        update_modified: bool = True,
        commit: bool = False,
        notify: bool = False,
        **kwargs,
    ) -> None:
        """Updates the document with the given key-value pairs."""

        self.db_set(kwargs, update_modified=update_modified, notify=notify, commit=commit)


@frappe.whitelist(methods=["POST"])
def bulk_retry(names: JSONList[str]) -> None:
    """Retries the emails with the given names."""

    frappe.only_for("System Manager")

    for name in names:
        doc = frappe.get_doc("Mail Queue", name)
        if doc.status in ["Failed", "Failed to Draft", "Failed to Submit"]:
            doc.retry()

    frappe.msgprint(
        _("Successfully retried {0} emails.").format(frappe.bold(len(names))),
        indicator="green",
        alert=True,
    )


def json_loads(data: str | None, default: Any = None) -> list | dict | None:
    """Loads the given JSON data and returns it as a list or dict."""

    if data:
        return json.loads(data)

    return default


def _megabytes(octets: int) -> str:
    return f"{octets / (1024 * 1024):.1f} MB"


def _refusal(answer: dict | None, creation_id: str) -> dict | None:
    """The error a stored draft or submit answer carries: the call's own when the server refused
    the whole call, else the one against the object."""

    answer = answer or {}
    return answer.get("error") or (answer.get("notCreated") or {}).get(creation_id)


def _is_rate_limit(refusal: dict | None) -> bool:
    """Whether a submission refusal is a sending-rate limit: JMAP's `rateLimit`, or the
    "452 4.4.5 Rate limit exceeded" a Stalwart cluster answers at MAIL FROM as `forbiddenMailFrom`."""

    if not refusal:
        return False
    if refusal.get("type") == "rateLimit":
        return True
    return (
        refusal.get("type") == "forbiddenMailFrom"
        and "rate limit" in (refusal.get("description") or "").lower()
    )


def get_next_retry_after(retries: int) -> str:
    """Returns the next retry after datetime."""

    next_retry_after_minutes = retries * (retries + 1)
    return add_to_date(now(), minutes=next_retry_after_minutes)


def process_pending_emails(mails: list[str]) -> None:
    """Process pending emails.

    Once the server refuses a sender for its per-minute limit, the rest of that sender's mail in
    this job is put back as Pending, due when the limit lifts, and other senders' mail goes on.
    A rate-limited mail is not a failure toward the abort rule.
    """

    failed_mails = []
    rate_limited_senders: set[tuple[str, str]] = set()
    total_count = len(mails)

    for mail in mails:
        doc: MailQueue = frappe.get_doc("Mail Queue", mail)
        sender = (doc.account, doc.user)
        if sender in rate_limited_senders:
            doc._db_set(status="Pending", next_retry_after=add_to_date(now(), minutes=RATE_LIMIT_MINUTES))
            continue

        doc._process()

        if doc.is_rate_limited:
            rate_limited_senders.add(sender)
        elif doc.status in ["Failed", "Failed to Draft", "Failed to Submit"]:
            failed_mails.append(mail)

            retries = len(failed_mails)
            failure_ratio = retries / total_count

            if failure_ratio > 0.33 and retries > 50:
                frappe.throw(
                    _(
                        "Email processing aborted: {retries} out of {total_count} emails failed "
                        "({failure_rate:.2%} failure rate). Please investigate the issue before retrying."
                    ).format(retries=retries, total_count=total_count, failure_rate=failure_ratio)
                )


def enqueue_process_pending_emails(batch_size: int | None = None, max_batch_size: int | None = None) -> None:
    """Enqueue process pending emails."""

    batch_size = batch_size or cint(get_config("process_pending_emails_batch_size"))
    max_batch_size = max_batch_size or cint(get_config("process_pending_emails_max_batch_size"))

    if batch_size > max_batch_size:
        batch_size = max_batch_size

    MQ = frappe.qb.DocType("Mail Queue")

    priority_order = Case()
    priority_order.when(MQ.priority == "High", 1)
    priority_order.when(MQ.priority == "Normal", 2)
    priority_order.when(MQ.priority == "Low", 3)
    priority_order.else_(4)

    mails = (
        frappe.qb.from_(MQ)
        .select(MQ.name)
        .where(
            (
                (MQ.status == "Pending")
                & (MQ.next_retry_after.isnull() | (MQ.next_retry_after <= now_datetime()))
            )
            | (
                (MQ.retries < MQ.max_retries)
                & (MQ.next_retry_after <= now_datetime())
                & (MQ.status.isin(["Failed", "Failed to Draft", "Failed to Submit"]))
            )
            | ((MQ.status == "Queued") & (MQ.queued_at <= get_datetime(add_to_date(now(), minutes=-30))))
        )
        .orderby(priority_order, MQ.creation, MQ.retries, order=Order.asc)
        .limit(max_batch_size)
    ).run(pluck="name")

    if not mails:
        return

    try:
        (
            frappe.qb.update(MQ)
            .set(MQ.status, "Queued")
            .set(MQ.queued_at, now())
            .where((MQ.name.isin(mails)) & (MQ.status.notin(["Drafted", "Submitted"])))
        ).run()

        for i, batch in enumerate(create_batch(mails, batch_size), start=1):
            frappe.enqueue(
                process_pending_emails,
                queue="long",
                timeout=cint(get_config("process_pending_emails_timeout")),
                job_name=f"process_pending_emails_{i}_{len(batch)}",
                enqueue_after_commit=False,
                mails=batch,
            )

        if len(mails) == max_batch_size:
            enqueue_process_pending_emails(batch_size, max_batch_size)

    except Exception:
        log_mail_error(_("Failed - Enqueue Process Pending Emails"), frappe.get_traceback(with_context=True))
