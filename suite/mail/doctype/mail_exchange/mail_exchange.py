# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json
import os
import shutil
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.query_builder import Order
from frappe.utils import (
    add_to_date,
    cint,
    create_batch,
    get_bench_path,
    get_datetime,
    get_url,
    get_user_display_id,
    now,
    random_string,
    time_diff_in_seconds,
)

from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user
from suite.mail.jmap import (
    EXCHANGE_TIMEOUT,
    SuiteJMAPClient,
    account_view,
    chunked_get,
    download_blobs,
    get_cached_mailboxes,
    get_jmap_client,
    omit_none,
)
from suite.mail.utils import (
    get_config,
    get_mail_export_directory,
)
from suite.mail.utils.logger import ExchangeLogger, get_exchange_logger
from suite.mail.utils.user import get_user_email_address, is_jmap_configured
from suite.suite_core import suite_email
from suite.utils import log_error, reconnect_on_failure
from suite.utils.file import compress_directory
from suite.utils.permissions import OwnerFromUser
from suite.utils.user import is_administrator
from suite.utils.validation import parse_json

MAILDIR_FLAG_MAP: dict[str, str] = {
    "$seen": "S",
    "$flagged": "F",
    "$answered": "R",
    "$draft": "D",
}


@dataclass(slots=True)
class ExportEmail:
    id: str
    sender: dict[str, str]
    blob_id: str
    keywords: set[str]
    mailbox_ids: set[str]
    message_id: str
    received_at: datetime
    raw: bytes


class ExportWriter:
    @classmethod
    def write(
        cls,
        format: Literal["jmap", "mbox", "maildir", "maildir-nested"],
        emails: list[ExportEmail],
        out_dir: str,
        mailbox_map: dict[str, str],
    ) -> None:
        """Writes the exported messages in the specified format."""

        writers = {
            "jmap": cls._jmap,
            "mbox": cls._mbox,
            "maildir": cls._maildir,
            "maildir-nested": cls._maildir_nested,
        }

        if format not in writers:
            frappe.throw(_("Unsupported export format: {0}").format(format))

        writers[format](emails, out_dir, mailbox_map)

    @staticmethod
    def write_meta(metadata: list[dict], out_dir: str) -> None:
        """Writes the exported email metadata in emails.json file."""

        _metadata: list[dict] = []
        for meta in metadata:
            _metadata.append(
                {
                    "id": meta["id"],
                    "blobId": meta["blobId"],
                    "keywords": meta["keywords"],
                    "mailboxIds": meta["mailboxIds"],
                    "messageId": meta["messageId"],
                    "receivedAt": meta["receivedAt"],
                }
            )

        with open(os.path.join(out_dir, "emails.json"), "w") as f:
            json.dump(_metadata, f, indent=4)

    @staticmethod
    def _jmap(emails: list[ExportEmail], out_dir: str, *args, **kwargs) -> None:
        """Writes the exported messages in JMAP format."""

        blobs = os.path.join(out_dir, "blobs")
        os.makedirs(blobs, exist_ok=True)
        for e in emails:
            with open(os.path.join(blobs, e.blob_id), "wb") as f:
                f.write(e.raw)

    @staticmethod
    def _mbox(emails: list[ExportEmail], out_dir: str, mailbox_map: dict[str, str]) -> None:
        """Writes the exported messages in MBOX format."""

        def from_line(sender: dict[str, str], received_at: datetime) -> bytes:
            """Generates the From line for MBOX format."""

            addr = sender.get("email", "unknown")
            return f"From {addr} {received_at.astimezone(UTC).ctime()}\n".encode()

        for e in emails:
            line = from_line(e.sender, e.received_at)
            for m_id in e.mailbox_ids:
                path = os.path.join(out_dir, f"{mailbox_map[m_id]}.mbox")
                with open(path, "ab") as f:
                    f.write(line)
                    f.write(e.raw)
                    if not e.raw.endswith(b"\n"):
                        f.write(b"\n")

    @staticmethod
    def _maildir(emails: list[ExportEmail], out_dir: str, *args, **kwargs) -> None:
        """Writes the exported messages in Maildir format."""

        for dir in ("tmp", "new", "cur"):
            os.makedirs(os.path.join(out_dir, dir), exist_ok=True)

        for e in emails:
            flags = "".join(sorted(MAILDIR_FLAG_MAP[k] for k in e.keywords if k in MAILDIR_FLAG_MAP))
            target = "cur" if "$seen" in e.keywords else "new"
            name = f"{uuid7()}:2,{flags}" if target == "cur" else str(uuid7())
            with open(os.path.join(out_dir, target, name), "wb") as f:
                f.write(e.raw)

    @staticmethod
    def _maildir_nested(emails: list[ExportEmail], out_dir: str, mailbox_map: dict[str, str]) -> None:
        """Writes the exported messages in Nested Maildir format."""

        def mailbox_to_root(mailbox_name: str) -> str:
            """Converts mailbox name to nested Maildir root path."""

            parts = mailbox_name.split("/")
            path = out_dir

            for part in parts:
                safe = part.replace(" ", "_")
                path = os.path.join(path, f".{safe}")

            return path

        for e in emails:
            flags = "".join(sorted(MAILDIR_FLAG_MAP[k] for k in e.keywords if k in MAILDIR_FLAG_MAP))
            target = "cur" if "$seen" in e.keywords else "new"

            for m_id in e.mailbox_ids:
                mailbox_name = mailbox_map[m_id]
                maildir_root = mailbox_to_root(mailbox_name)

                for d in ("new", "cur"):
                    os.makedirs(os.path.join(maildir_root, d), exist_ok=True)

                filename = f"{uuid7()}:2,{flags}" if target == "cur" else str(uuid7())
                with open(os.path.join(maildir_root, target, filename), "wb") as f:
                    f.write(e.raw)


class MailExchange(OwnerFromUser, Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        account: DF.Link
        amended_from: DF.Link | None
        completed_at: DF.Datetime | None
        deduplicate_export: DF.Check
        duration: DF.Float
        export_archive_type: DF.Literal[".zip", ".tgz", ".tar.gz"]
        export_filter: DF.JSON | None
        export_format: DF.Literal["jmap", "mbox", "maildir", "maildir-nested"]
        export_limit: DF.Int
        export_sort: DF.Literal["", "Received At (ASC)", "Received At (DESC)"]
        operation: DF.Literal["Export"]
        output: DF.Code | None
        queued_at: DF.Datetime | None
        retries: DF.Int
        started_after: DF.Float
        started_at: DF.Datetime | None
        status: DF.Literal["Draft", "Queued", "In Progress", "Completed", "Failed", "Cancelled"]
        user: DF.Link
    # end: auto-generated types

    @property
    def max_export(self) -> int:
        """Returns the maximum number of emails allowed for export."""

        return cint(get_config("exchange_max_export"))

    @property
    def export_filter_dict(self) -> dict:
        """Returns the export filter as a dictionary."""

        return json.loads(self.export_filter) if self.export_filter else {}

    @property
    def export_sort_clause(self) -> list[dict]:
        """Returns the export sort as a list of dictionaries."""

        if self.export_sort == "Received At (DESC)":
            return [{"property": "receivedAt", "isAscending": False}]
        return [{"property": "receivedAt", "isAscending": True}]

    def autoname(self) -> None:
        self.name = str(uuid7())

    def validate(self) -> None:
        if self.is_new():
            self.validate_account()

        self.validate_export()

    def before_submit(self) -> None:
        self.status = "Queued"
        self.queued_at = now()

    def on_submit(self) -> None:
        self.process()

    def before_cancel(self) -> None:
        self.status = "Cancelled"

    def validate_account(self) -> None:
        """Validate that the selected user can authenticate and has access to the account."""

        if not is_jmap_configured(self.user):
            frappe.throw(
                _("User {0} does not have JMAP settings configured.").format(
                    frappe.bold(get_user_display_id(self.user))
                ),
                frappe.PermissionError,
            )

        is_jmap_account_belongs_to_user(self.account, self.user, raise_exception=True)

    def validate_export(self) -> None:
        """Validate the export parameters."""

        if self.export_filter:
            export_filter = parse_json(dict[str, Any], self.export_filter, _("Filter"))
            self.export_filter = json.dumps(export_filter, indent=4)

        if not self.export_archive_type:
            frappe.throw(_("Archive Type is required."))

        if not self.export_sort:
            self.export_sort = "Received At (ASC)"

        if self.export_limit:
            export_limit = cint(self.export_limit)
            if export_limit <= 0:
                frappe.throw(_("Export Limit must be greater than zero."))
            if export_limit > self.max_export:
                frappe.throw(_("Export Limit cannot exceed {0}.").format(self.max_export))
            self.export_limit = export_limit
        else:
            self.export_limit = self.max_export

    def _get_logger(self) -> ExchangeLogger:
        """Returns a structured event logger bound to this exchange's context."""

        return get_exchange_logger(
            {
                "req_id": random_string(10),
                "exchange": self.name,
                "key": "mail",
                "operation": self.operation,
                "user": self.user,
                "account": self.account,
            }
        )

    def process(self) -> None:
        """Enqueue the export."""

        job_id = f"{self.name}:mail:export"
        frappe.enqueue_doc(
            self.doctype,
            self.name,
            "_export",
            queue="long",
            timeout=cint(get_config("exchange_export_timeout")),
            job_id=job_id,
            deduplicate=True,
            enqueue_after_commit=True,
        )
        self._get_logger().debug("export-enqueued", job_id=job_id, format=self.export_format)

    @frappe.whitelist(methods=["POST"])
    def retry(self) -> None:
        """Retry the export."""

        frappe.only_for("System Manager")

        self._get_logger().info("retry-requested", status=self.status, retries=cint(self.retries))

        if self.docstatus != 1:
            frappe.throw(_("Only submitted mail exchange can be retried."))
        elif self.status not in ["Queued", "In Progress", "Failed"]:
            frappe.throw(
                _("Only mail exchange with status 'Queued', 'In Progress', or 'Failed' can be retried.")
            )
        elif self.operation != "Export":
            frappe.throw(_("Only a mail export can be retried."))

        for file in frappe.db.get_all(
            "File",
            {"attached_to_doctype": self.doctype, "attached_to_name": self.name, "attached_to_field": "file"},
            pluck="name",
        ):
            frappe.delete_doc("File", file)

        self._db_set(status="Queued", queued_at=now())
        self.process()

    @reconnect_on_failure()
    def _export(self) -> None:
        """Exports the mail data."""

        logger = self._get_logger()
        logger.info("export-started", format=self.export_format, archive_type=self.export_archive_type)

        self._mark_started()
        self._log_output(_("Starting export to {0} format.").format(self.export_format.upper()))
        out_dir = os.path.join(get_mail_export_directory(), self.name)
        os.makedirs(out_dir, exist_ok=True)

        kwargs = {}
        try:
            client = get_exchange_client(self.user, self.account)
            total = query_email_ids(client, self.export_filter_dict, limit=1)["total"]
            limit = min(total, cint(self.export_limit or total))
            logger.info("export-query-resolved", total=total, limit=limit, max_export=self.max_export)
            self._log_output(
                _("Found {0} message(s) matching the filter; exporting up to {1}.").format(total, limit)
            )

            if limit > self.max_export:
                frappe.throw(_("Export limit exceeded."))

            ids = query_email_ids(client, self.export_filter_dict, sort=self.export_sort_clause, limit=limit)[
                "ids"
            ]
            if not ids:
                frappe.throw(_("No messages found for export."))

            properties = ["id", "from", "blobId", "keywords", "mailboxIds", "messageId", "receivedAt"]
            emails = [
                e.to_wire()
                for e in chunked_get(
                    client, lambda b, chunk: b.mail.email.get(ids=chunk, properties=properties), ids
                )
            ]

            if self.deduplicate_export:
                fetched = len(emails)
                unique_emails = {}
                for e in emails:
                    key = (e.get("messageId") or [e["id"]])[0]
                    if key not in unique_emails:
                        unique_emails[key] = e
                emails = list(unique_emails.values())
                logger.debug("export-deduplicated", fetched=fetched, unique=len(emails))
                self._log_output(
                    _("Removed {0} duplicate(s); {1} unique message(s) remain.").format(
                        fetched - len(emails), len(emails)
                    )
                )

            mailbox_map = {}
            if self.export_format == "mbox":
                mailbox_map = {m["id"]: m["name"] for m in get_cached_mailboxes(self.account)}
            elif self.export_format == "maildir-nested":
                mailbox_map = self._build_mailbox_map(get_cached_mailboxes(self.account))

            self._export_batches(client, emails, out_dir, mailbox_map, logger)

            self._log_output(
                _("Packaging exported messages into a {0} archive.").format(self.export_archive_type)
            )
            self._attach_export(out_dir)

            logger.info("export-completed", emails=len(emails))
            self._log_output(_("Export completed successfully. {0} message(s) exported.").format(len(emails)))
            kwargs.update({"status": "Completed"})
        except Exception:
            logger.exception("export-failed")
            self._log_output(_("Export failed. See the error details below."))
            kwargs.update(
                {"status": "Failed", "output": f"{self.output}\n\n{frappe.get_traceback(with_context=False)}"}
            )
        finally:
            shutil.rmtree(out_dir, ignore_errors=True)

        self._mark_completed(**kwargs)
        self._notify_user(success=kwargs.get("status") == "Completed")

    def _mark_started(self) -> None:
        """Marks the mail exchange as started and updates the started_at and started_after fields."""

        started_at = now()
        self._db_set(
            status="In Progress",
            started_at=started_at,
            started_after=time_diff_in_seconds(started_at, self.queued_at),
            output="",
        )

    def _mark_completed(self, **kwargs) -> None:
        """Marks the mail exchange as completed and updates the completed_at and duration fields."""

        kwargs["completed_at"] = now()
        kwargs["duration"] = time_diff_in_seconds(kwargs["completed_at"], self.started_at)

        if kwargs["status"] == "Failed":
            kwargs["retries"] = cint(self.retries) + 1

        self._db_set(**kwargs)

    def _export_batches(
        self,
        client: SuiteJMAPClient,
        emails: list[dict],
        out_dir: str,
        mailbox_map: dict[str, str],
        logger: ExchangeLogger,
    ) -> None:
        """Exports emails in batches, downloading each batch's blobs concurrently."""

        if self.export_format == "jmap":
            ExportWriter.write_meta(emails, out_dir)

        total = len(emails)
        exported = 0
        batch_size = cint(get_config("exchange_export_batch_size"))
        for batch in create_batch(emails, batch_size):
            blobs = [(e["blobId"], None) for e in batch if e.get("blobId")]
            data = download_blobs(client, blobs)

            export_emails = []
            for e in batch:
                if e.get("blobId") not in data:
                    logger.warning("export-blob-missing", id=e.get("id"), blob_id=e.get("blobId"))
                    continue

                export_emails.append(
                    ExportEmail(
                        id=e["id"],
                        sender=(e.get("from") or [{}])[0],
                        blob_id=e["blobId"],
                        keywords=set(e["keywords"].keys()),
                        mailbox_ids=set(e["mailboxIds"].keys()),
                        message_id=(e.get("messageId") or [""])[0],
                        received_at=datetime.fromisoformat(e["receivedAt"]),
                        raw=data[e["blobId"]],
                    )
                )

            ExportWriter.write(self.export_format, export_emails, out_dir, mailbox_map)

            exported += len(export_emails)
            logger.debug("export-batch-written", batch=len(export_emails), exported=exported, total=total)
            self._log_output(_("Exported {0} of {1} message(s).").format(exported, total))

    def _build_mailbox_map(self, mailboxes: list[dict]) -> dict[str, str]:
        """Builds a mapping of mailbox IDs to their full paths."""

        by_id = {m["id"]: m for m in mailboxes}
        result: dict[str, str] = {}

        def resolve_path(mailbox_id: str) -> str:
            if mailbox_id in result:
                return result[mailbox_id]

            mailbox = by_id[mailbox_id]
            name = mailbox["name"]
            parent_id = mailbox.get("parentId")

            if parent_id:
                parent_path = resolve_path(parent_id)
                path = f"{parent_path}/{name}"
            else:
                path = name

            result[mailbox_id] = path
            return path

        for mailbox_id in by_id:
            resolve_path(mailbox_id)

        return result

    def _attach_export(self, out_dir: str) -> None:
        """Attaches the exported file to the mail exchange."""

        archive = f"{self.name}{self.export_archive_type}"
        url = f"/private/files/{archive}"
        path = os.path.join(get_bench_path(), f"sites/{frappe.local.site}{url}")
        compress_directory(out_dir, path)

        file = frappe.new_doc("File")
        file.is_private = 1
        file.file_url = url
        file.file_name = archive
        file.attached_to_doctype = self.doctype
        file.attached_to_name = self.name
        file.attached_to_field = "file"
        file.insert()

        frappe.db.set_value("File", file.name, {"file_url": url, "file_name": archive})

    def _notify_user(self, success: bool) -> None:
        """Sends notification email to the owner of the mail exchange."""

        if is_administrator(self.owner):
            return
        if not (email := get_user_email_address(self.owner)):
            return

        action = "Export"
        subject = _("Mail Data {0} {1}").format(action, "Completed" if success else "Failed")
        frappe.publish_realtime(
            "mail_exchange_completed",
            {"action": action, "success": success, "message": subject},
            user=self.user,
        )
        link = get_url(f"/mail/mail-exchanges/{self.name}")
        suite_email.enqueue(
            "data-exchange",
            email,
            {"app": "Mail", "action": action, "succeeded": success, "link": link},
            local={
                "subject": subject,
                "template": "generic",
                "args": {
                    "title": subject,
                    "description": _("View details for this exchange."),
                    "button": _("View {0}").format(action),
                    "link": link,
                },
            },
        )

    def _log_output(self, message: str) -> None:
        """Appends a timestamped, user-friendly line to the `output` field and persists it.

        These messages are surfaced in the UI so the user can follow the progress of the
        background export as it happens."""

        line = f"[{now()}] {message}"
        self.output = f"{self.output}\n{line}" if self.output else line
        self._db_set(output=self.output)

    def _db_set(self, **kwargs) -> None:
        """Updates the document with the given key-value pairs."""

        self.db_set(kwargs, notify=True, commit=True)


def get_exchange_client(
    user: str,
    account: str,
    ignore_permissions: bool = False,
) -> SuiteJMAPClient:
    """Returns an account-scoped JMAP client configured with the longer exchange timeouts."""

    return account_view(
        get_jmap_client(user, ignore_permissions=ignore_permissions, timeout=EXCHANGE_TIMEOUT), account
    )


def query_email_ids(
    client: SuiteJMAPClient, filter: dict | None, limit: int, sort: list[dict] | None = None
) -> dict:
    """Paginates Email/query until `limit` ids are collected, returning `{"ids", "total"}`."""

    ids: list[str] = []
    total = None
    position = 0
    batch_size = min(limit, client.capabilities.limits.max_objects_in_get)
    sort = sort or [{"property": "receivedAt", "isAscending": False}]

    while len(ids) < limit:
        current_batch_size = min(batch_size, limit - len(ids))

        with client.batch() as b:
            handle = b.mail.email.query(
                position=position,
                limit=current_batch_size,
                sort=sort,
                calculate_total=total is None,
                **omit_none(filter=filter),
            )

        response = handle.result
        ids.extend(response.ids)

        if total is None:
            total = response.total

        if len(response.ids) < current_batch_size or (total is not None and len(ids) >= total):
            break

        position += len(response.ids)

    return {"ids": ids[:limit], "total": total}


def retry_stuck_mail_exchanges() -> None:
    """Called by the scheduler to retry stuck mail exchanges."""

    ME = frappe.qb.DocType("Mail Exchange")
    exchanges = (
        frappe.qb.from_(ME)
        .select(ME.name)
        .where(
            (ME.operation == "Export")
            & (ME.status.isin(["Queued", "In Progress"]))
            & (ME.queued_at <= get_datetime(add_to_date(now(), days=-1)))
        )
        .orderby(ME.queued_at, order=Order.asc)
    ).run(pluck="name")

    for exchange in exchanges:
        try:
            frappe.get_doc("Mail Exchange", exchange).retry()
        except Exception:
            frappe.db.rollback()
            log_error(
                module="Mail",
                title=f"Failed to retry stuck Mail Exchange {exchange}",
                message=frappe.get_traceback(),
            )


def clean_mail_export_directories() -> None:
    """Called by the scheduler to clean up mail export directories."""

    base = get_mail_export_directory()
    for item in os.listdir(base):
        path = os.path.join(base, item)
        if os.path.isdir(path):
            if frappe.db.exists("Mail Exchange", {"name": item, "status": "In Progress"}):
                continue
            shutil.rmtree(path, ignore_errors=True)
        else:
            os.remove(path)
