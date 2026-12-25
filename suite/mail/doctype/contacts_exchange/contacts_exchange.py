# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json
import os
import shutil
from typing import Any, Literal
from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.query_builder import Order
from frappe.utils import (
    add_to_date,
    cint,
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
    get_cached_address_books,
    get_jmap_client,
    omit_none,
)
from suite.mail.utils import (
    get_config,
    get_contacts_export_directory,
)
from suite.mail.utils.logger import ExchangeLogger, get_exchange_logger
from suite.mail.utils.user import (
    get_user_email_address,
    is_jmap_configured,
)
from suite.suite_core import suite_email
from suite.utils import log_error, reconnect_on_failure
from suite.utils.file import compress_directory
from suite.utils.permissions import OwnerFromUser
from suite.utils.user import is_administrator
from suite.utils.validation import parse_json

N_COMPONENT_ORDER = ("surname", "given", "given2", "title", "generation")

CARD_PROPERTIES = [
    "id",
    "addressBookIds",
    "blobId",
    "uid",
    "kind",
    "prodId",
    "version",
    "created",
    "updated",
    "fullName",
    "name",
    "nickNames",
    "categories",
    "notes",
    "anniversaries",
    "urls",
    "relatedTo",
    "organizations",
    "titles",
    "roles",
    "emails",
    "phones",
    "addresses",
    "onlineServices",
    "preferredLanguages",
    "speakToAs",
    "gender",
    "timeZones",
    "photos",
    "members",
    "preferredContactChannels",
    "localizations",
    "extensions",
]


class ContactsExchange(OwnerFromUser, Document):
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
        export_format: DF.Literal["jmap", "vcf"]
        export_limit: DF.Int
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
        """Returns the maximum number of contacts allowed for export."""

        return cint(get_config("exchange_max_export"))

    @property
    def export_filter_dict(self) -> dict:
        """Returns the export filter as a dictionary."""

        return json.loads(self.export_filter) if self.export_filter else {}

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
                "kind": "contacts",
                "operation": self.operation,
                "user": self.user,
                "account": self.account,
            }
        )

    def process(self) -> None:
        """Enqueue the export."""

        job_id = f"{self.name}:contacts:export"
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
            frappe.throw(_("Only submitted contacts exchange can be retried."))
        elif self.status not in ["Queued", "In Progress", "Failed"]:
            frappe.throw(
                _("Only contacts exchange with status 'Queued', 'In Progress', or 'Failed' can be retried.")
            )
        elif self.operation != "Export":
            frappe.throw(_("Only a contacts export can be retried."))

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
        """Exports the contact cards."""

        logger = self._get_logger()
        logger.info("export-started", format=self.export_format, archive_type=self.export_archive_type)

        self._mark_started()
        self._log_output(_("Starting export to {0} format.").format(self.export_format.upper()))
        out_dir = os.path.join(get_contacts_export_directory(), self.name)
        os.makedirs(out_dir, exist_ok=True)

        kwargs = {}
        try:
            client = get_exchange_client(self.user, self.account)

            limit = min(self.max_export, cint(self.export_limit or self.max_export))
            data = query_card_ids(client, self.export_filter_dict, limit=limit)
            ids = data.get("ids", [])
            total = data.get("total")
            logger.info("export-query-resolved", total=total, fetched=len(ids), max_export=self.max_export)
            self._log_output(
                _("Found {0} contact(s) matching the filter; exporting up to {1}.").format(
                    total if total is not None else len(ids), len(ids)
                )
            )

            if not ids:
                frappe.throw(_("No contacts found for export."))

            cards = [
                c.to_wire()
                for c in chunked_get(
                    client,
                    lambda b, chunk: b.contacts.contact_card.get(ids=chunk, properties=CARD_PROPERTIES),
                    ids,
                )
            ]

            if self.deduplicate_export:
                fetched = len(cards)
                unique: dict[str, dict] = {}
                for c in cards:
                    key = c.get("uid") or c.get("id")
                    if key not in unique:
                        unique[key] = c
                cards = list(unique.values())
                logger.debug("export-deduplicated", fetched=fetched, unique=len(cards))
                self._log_output(
                    _("Removed {0} duplicate(s); {1} unique contact(s) remain.").format(
                        fetched - len(cards), len(cards)
                    )
                )

            referenced_ids = {book_id for card in cards for book_id in (card.get("addressBookIds") or {})}
            address_book_map = {
                b["id"]: b["name"]
                for b in get_cached_address_books(self.account)
                if b["id"] in referenced_ids
            }
            ContactsExportWriter.write(self.export_format, cards, out_dir, address_book_map)
            self._log_output(_("Wrote {0} contact(s) to the export directory.").format(len(cards)))

            self._log_output(
                _("Packaging exported contacts into a {0} archive.").format(self.export_archive_type)
            )
            self._attach_export(out_dir)

            logger.info("export-completed", cards=len(cards))
            self._log_output(_("Export completed successfully. {0} contact(s) exported.").format(len(cards)))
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
        """Marks the contacts exchange as started and updates the started_at and started_after fields."""

        started_at = now()
        self._db_set(
            status="In Progress",
            started_at=started_at,
            started_after=time_diff_in_seconds(started_at, self.queued_at),
            output="",
        )

    def _mark_completed(self, **kwargs) -> None:
        """Marks the contacts exchange as completed and updates the completed_at and duration fields."""

        kwargs["completed_at"] = now()
        kwargs["duration"] = time_diff_in_seconds(kwargs["completed_at"], self.started_at)

        if kwargs["status"] == "Failed":
            kwargs["retries"] = cint(self.retries) + 1

        self._db_set(**kwargs)

    def _attach_export(self, out_dir: str) -> None:
        """Attaches the exported file to the contacts exchange."""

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
        """Sends notification email to the owner of the contacts exchange."""

        if is_administrator(self.owner):
            return
        if not (email := get_user_email_address(self.owner)):
            return

        action = "Export"
        subject = _("Contacts Data {0} {1}").format(action, "Completed" if success else "Failed")
        frappe.publish_realtime(
            "contacts_exchange_completed",
            {"action": action, "success": success, "message": subject},
            user=self.user,
        )
        link = get_url(f"/mail/contacts-exchanges/{self.name}")
        suite_email.enqueue(
            "data-exchange",
            email,
            {"app": "Contacts", "action": action, "succeeded": success, "link": link},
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


class ContactsExportWriter:
    @classmethod
    def write(
        cls,
        format: Literal["jmap", "vcf"],
        cards: list[dict],
        out_dir: str,
        address_book_map: dict[str, str],
    ) -> None:
        """Writes the exported cards in the specified format."""

        writers = {
            "jmap": cls._jmap,
            "vcf": cls._vcf,
        }

        if format not in writers:
            frappe.throw(_("Unsupported export format: {0}").format(format))

        writers[format](cards, out_dir, address_book_map)

    @staticmethod
    def _jmap(cards: list[dict], out_dir: str, address_book_map: dict[str, str]) -> None:
        """Writes the raw JSContact cards and the address book map (fully round-trippable)."""

        with open(os.path.join(out_dir, "cards.json"), "w") as f:
            json.dump(cards, f, indent=4)

        with open(os.path.join(out_dir, "addressbooks.json"), "w") as f:
            json.dump(address_book_map, f, indent=4)

    @staticmethod
    def _vcf(cards: list[dict], out_dir: str, address_book_map: dict[str, str]) -> None:
        """Writes one .vcf file per address book, mirroring mbox's one-file-per-mailbox layout."""

        def safe_name(name: str) -> str:
            return (
                "".join(c if c.isalnum() or c in (" ", "-", "_") else "_" for c in name).strip()
                or "addressbook"
            )

        by_book: dict[str, list[dict]] = {}
        for card in cards:
            book_ids = list((card.get("addressBookIds") or {}).keys()) or ["__default__"]
            for book_id in book_ids:
                by_book.setdefault(book_id, []).append(card)

        used_names: set[str] = set()
        for book_id, book_cards in by_book.items():
            book_name = address_book_map.get(book_id, "Contacts")
            categories = [book_name] if book_id in address_book_map else None

            vcards = [card_to_vcard(card, categories) for card in book_cards]

            file_name = safe_name(book_name)
            candidate = file_name
            suffix = 1
            while candidate in used_names:
                suffix += 1
                candidate = f"{file_name}_{suffix}"
            used_names.add(candidate)

            with open(os.path.join(out_dir, f"{candidate}.vcf"), "w", encoding="utf-8") as f:
                f.write("\r\n".join(vcards))
                f.write("\r\n")


def get_exchange_client(
    user: str,
    account: str,
    ignore_permissions: bool = False,
) -> SuiteJMAPClient:
    """Returns an account-scoped JMAP client configured with the longer exchange timeouts."""

    return account_view(
        get_jmap_client(user, ignore_permissions=ignore_permissions, timeout=EXCHANGE_TIMEOUT), account
    )


def query_card_ids(client: SuiteJMAPClient, filter: dict | None, limit: int) -> dict:
    """Paginates ContactCard/query until `limit` ids are collected, returning `{"ids", "total"}`."""

    ids: list[str] = []
    total = None
    position = 0
    batch_size = min(limit, client.capabilities.limits.max_objects_in_get)

    while len(ids) < limit:
        current_batch_size = min(batch_size, limit - len(ids))

        with client.batch() as b:
            handle = b.contacts.contact_card.query(
                position=position,
                limit=current_batch_size,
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


_CONTEXT_TYPE_MAP = {
    "work": "work",
    "private": "home",
    "home": "home",
}


def _vcard_escape(value: str) -> str:
    """Escapes a value for use in a vCard property, per RFC 6350."""

    if value is None:
        return ""
    return str(value).replace("\\", "\\\\").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")


def _fold_line(line: str) -> str:
    """Folds a vCard content line at 75 octets, continuing with a leading space (RFC 6350)."""

    encoded = line.encode("utf-8")
    if len(encoded) <= 75:
        return line

    chunks = []
    start = 0
    limit = 75
    while start < len(encoded):
        end = min(start + limit, len(encoded))
        while end < len(encoded) and (encoded[end] & 0xC0) == 0x80:
            end -= 1
        chunks.append(encoded[start:end].decode("utf-8"))
        start = end
        limit = 74

    return "\r\n ".join(chunks)


def _contexts_to_types(contexts: dict | None) -> list[str]:
    """Maps a JSContact ``contexts`` map to vCard TYPE parameter values."""

    types = []
    for context in contexts or {}:
        if mapped := _CONTEXT_TYPE_MAP.get(context.lower()):
            if mapped not in types:
                types.append(mapped)
    return types


def _name_components(name: dict | None) -> dict[str, list[str]]:
    """Groups a JSContact Name's components by kind."""

    grouped: dict[str, list[str]] = {}
    for component in (name or {}).get("components") or []:
        kind = component.get("kind")
        value = component.get("value")
        if kind and value:
            grouped.setdefault(kind, []).append(value)
    return grouped


def card_to_vcard(card: dict, categories: list[str] | None = None) -> str:
    """Converts a single JSContact Card into a vCard 4.0 string."""

    lines = ["BEGIN:VCARD", "VERSION:4.0"]

    def add(prop: str, value: str, params: str = "") -> None:
        if value in (None, ""):
            return
        lines.append(_fold_line(f"{prop}{params}:{value}"))

    if uid := card.get("uid"):
        add("UID", _vcard_escape(uid))

    kind = card.get("kind")
    if kind and kind != "individual":
        add("KIND", _vcard_escape(kind))

    name = card.get("name") or {}
    if full := name.get("full"):
        add("FN", _vcard_escape(full))

    grouped = _name_components(name)
    if grouped:
        n_value = ";".join(
            ",".join(_vcard_escape(v) for v in grouped.get(kind, [])) for kind in N_COMPONENT_ORDER
        )
        add("N", n_value)
    elif full:
        add("N", f"{_vcard_escape(full)};;;;")

    for nick in (card.get("nickNames") or {}).values():
        add("NICKNAME", _vcard_escape(nick.get("name")))

    for org in (card.get("organizations") or {}).values():
        parts = [org.get("name") or ""]
        parts.extend(unit.get("name") or "" for unit in org.get("units") or [])
        add("ORG", ";".join(_vcard_escape(p) for p in parts))

    for title in (card.get("titles") or {}).values():
        prop = "ROLE" if title.get("kind") == "role" else "TITLE"
        add(prop, _vcard_escape(title.get("name")))

    for email in (card.get("emails") or {}).values():
        types = _contexts_to_types(email.get("contexts"))
        params = f";TYPE={','.join(types)}" if types else ""
        add("EMAIL", _vcard_escape(email.get("address")), params)

    for phone in (card.get("phones") or {}).values():
        types = _contexts_to_types(phone.get("contexts"))
        types.extend(f for f in (phone.get("features") or {}) if f not in types)
        params = f";TYPE={','.join(types)}" if types else ""
        add("TEL", _vcard_escape(phone.get("number")), params)

    for address in (card.get("addresses") or {}).values():
        types = _contexts_to_types(address.get("contexts"))
        params = f";TYPE={','.join(types)}" if types else ""
        add("ADR", _address_to_vcard(address), params)

    for note in (card.get("notes") or {}).values():
        add("NOTE", _vcard_escape(note.get("note")))

    for url in (card.get("urls") or card.get("links") or {}).values():
        add("URL", _vcard_escape(url.get("uri") or url.get("url") or url.get("href")))

    for anniversary in (card.get("anniversaries") or {}).values():
        if date := _anniversary_date(anniversary.get("date")):
            prop = "BDAY" if anniversary.get("kind") == "birth" else "ANNIVERSARY"
            add(prop, date)

    for photo in (card.get("photos") or card.get("media") or {}).values():
        if photo.get("kind") in (None, "photo") and (uri := photo.get("uri")):
            add("PHOTO", uri)

    keywords = list((card.get("categories") or card.get("keywords") or {}).keys())
    if categories:
        keywords = list(dict.fromkeys(keywords + categories))
    if keywords:
        add("CATEGORIES", ",".join(_vcard_escape(k) for k in keywords))

    for member in card.get("members") or {}:
        add("MEMBER", member if member.startswith("urn:") else f"urn:uuid:{member}")

    lines.append("END:VCARD")
    return "\r\n".join(lines)


def _address_to_vcard(address: dict) -> str:
    """Builds a vCard ADR value (POBox;Ext;Street;Locality;Region;Postcode;Country) from a JSContact address."""

    grouped: dict[str, list[str]] = {}
    for component in address.get("components") or []:
        kind = component.get("kind")
        value = component.get("value")
        if kind and value:
            grouped.setdefault(kind, []).append(value)

    def get(*kinds: str) -> str:
        for kind in kinds:
            if kind in grouped:
                return ",".join(_vcard_escape(v) for v in grouped[kind])
        return ""

    return ";".join(
        [
            get("postOfficeBox"),
            get("apartment", "floor", "room"),
            get("name", "street"),
            get("locality"),
            get("region"),
            get("postcode"),
            get("country"),
        ]
    )


def _anniversary_date(date: dict | str | None) -> str | None:
    """Renders a JSContact anniversary date as a vCard date string."""

    if not date:
        return None
    if isinstance(date, str):
        return date
    if utc := date.get("utc"):
        return utc
    year = date.get("year")
    month = date.get("month")
    day = date.get("day")
    if year and month and day:
        return f"{int(year):04d}{int(month):02d}{int(day):02d}"
    return None


def retry_stuck_contacts_exchanges() -> None:
    """Called by the scheduler to retry stuck contacts exchanges."""

    CE = frappe.qb.DocType("Contacts Exchange")
    exchanges = (
        frappe.qb.from_(CE)
        .select(CE.name)
        .where(
            (CE.operation == "Export")
            & (CE.status.isin(["Queued", "In Progress"]))
            & (CE.queued_at <= get_datetime(add_to_date(now(), days=-1)))
        )
        .orderby(CE.queued_at, order=Order.asc)
    ).run(pluck="name")

    for exchange in exchanges:
        try:
            frappe.get_doc("Contacts Exchange", exchange).retry()
        except Exception:
            frappe.db.rollback()
            log_error(
                module="Mail",
                title=f"Failed to retry stuck Contacts Exchange {exchange}",
                message=frappe.get_traceback(),
            )


def clean_contacts_export_directories() -> None:
    """Called by the scheduler to clean up contacts export directories."""

    base = get_contacts_export_directory()
    for item in os.listdir(base):
        path = os.path.join(base, item)
        if os.path.isdir(path):
            if frappe.db.exists("Contacts Exchange", {"name": item, "status": "In Progress"}):
                continue
            shutil.rmtree(path, ignore_errors=True)
        else:
            os.remove(path)
