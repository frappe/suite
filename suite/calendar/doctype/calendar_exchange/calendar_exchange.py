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

from suite.calendar import jmap_events
from suite.calendar.jscalendar import build_components
from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user
from suite.mail.jmap import (
    EXCHANGE_TIMEOUT,
    SuiteJMAPClient,
    account_view,
    get_jmap_client,
)
from suite.mail.utils import (
    get_calendar_export_directory,
    get_config,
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


class CalendarExchange(OwnerFromUser, Document):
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
        export_format: DF.Literal["jmap", "ics"]
        export_limit: DF.Int
        export_sort: DF.Literal["", "Start (ASC)", "Start (DESC)"]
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
        """Returns the maximum number of events allowed for export."""

        return cint(get_config("exchange_max_export"))

    @property
    def export_filter_dict(self) -> dict:
        """Returns the export filter as a dictionary."""

        return json.loads(self.export_filter) if self.export_filter else {}

    @property
    def export_sort_clause(self) -> list[dict]:
        """Returns the export sort as a list of dictionaries."""

        if self.export_sort == "Start (DESC)":
            return [{"property": "start", "isAscending": False}]
        return [{"property": "start", "isAscending": True}]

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
            self.export_sort = "Start (ASC)"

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
                "kind": "calendar",
                "operation": self.operation,
                "user": self.user,
                "account": self.account,
            }
        )

    def process(self) -> None:
        """Enqueue the export."""

        job_id = f"{self.name}:calendar:export"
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
            frappe.throw(_("Only submitted calendar exchange can be retried."))
        elif self.status not in ["Queued", "In Progress", "Failed"]:
            frappe.throw(
                _("Only calendar exchange with status 'Queued', 'In Progress', or 'Failed' can be retried.")
            )
        elif self.operation != "Export":
            frappe.throw(_("Only a calendar export can be retried."))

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
        """Exports the calendar events."""

        logger = self._get_logger()
        logger.info("export-started", format=self.export_format, archive_type=self.export_archive_type)

        self._mark_started()
        self._log_output(_("Starting export to {0} format.").format(self.export_format.upper()))
        out_dir = os.path.join(get_calendar_export_directory(), self.name)
        os.makedirs(out_dir, exist_ok=True)

        kwargs = {}
        try:
            client = get_exchange_client(self.user, self.account)

            limit = min(self.max_export, cint(self.export_limit or self.max_export))
            data = jmap_events.query_events(
                client, self.export_filter_dict, limit=limit, sort=self.export_sort_clause
            )
            ids = data.get("ids", [])
            total = data.get("total")
            logger.info("export-query-resolved", total=total, fetched=len(ids), max_export=self.max_export)
            self._log_output(
                _("Found {0} event(s) matching the filter; exporting up to {1}.").format(
                    total if total is not None else len(ids), len(ids)
                )
            )

            if not ids:
                frappe.throw(_("No calendar events found for export."))

            events = jmap_events.get_events(client, ids)

            if self.deduplicate_export:
                fetched = len(events)
                unique: dict[str, dict] = {}
                for e in events:
                    key = e.get("uid") or e.get("id")
                    if key not in unique:
                        unique[key] = e
                events = list(unique.values())
                logger.debug("export-deduplicated", fetched=fetched, unique=len(events))
                self._log_output(
                    _("Removed {0} duplicate(s); {1} unique event(s) remain.").format(
                        fetched - len(events), len(events)
                    )
                )

            calendar_map = {c["id"]: c["name"] for c in jmap_events.get_calendars(client)}
            CalendarExportWriter.write(self.export_format, events, out_dir, calendar_map)
            self._log_output(_("Wrote {0} event(s) to the export directory.").format(len(events)))

            self._log_output(
                _("Packaging exported events into a {0} archive.").format(self.export_archive_type)
            )
            self._attach_export(out_dir)

            logger.info("export-completed", events=len(events))
            self._log_output(_("Export completed successfully. {0} event(s) exported.").format(len(events)))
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
        """Marks the calendar exchange as started and updates the started_at and started_after fields."""

        started_at = now()
        self._db_set(
            status="In Progress",
            started_at=started_at,
            started_after=time_diff_in_seconds(started_at, self.queued_at),
            output="",
        )

    def _mark_completed(self, **kwargs) -> None:
        """Marks the calendar exchange as completed and updates the completed_at and duration fields."""

        kwargs["completed_at"] = now()
        kwargs["duration"] = time_diff_in_seconds(kwargs["completed_at"], self.started_at)

        if kwargs["status"] == "Failed":
            kwargs["retries"] = cint(self.retries) + 1

        self._db_set(**kwargs)

    def _attach_export(self, out_dir: str) -> None:
        """Attaches the exported file to the calendar exchange."""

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
        """Sends notification email to the owner of the calendar exchange."""

        if is_administrator(self.owner):
            return
        if not (email := get_user_email_address(self.owner)):
            return

        action = "Export"
        subject = _("Calendar Data {0} {1}").format(action, "Completed" if success else "Failed")
        frappe.publish_realtime(
            "calendar_exchange_completed",
            {"action": action, "success": success, "message": subject},
            user=self.user,
        )
        link = get_url(f"/mail/calendar-exchanges/{self.name}")
        suite_email.enqueue(
            "data-exchange",
            email,
            {"app": "Calendar", "action": action, "succeeded": success, "link": link},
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


class CalendarExportWriter:
    @classmethod
    def write(
        cls,
        format: Literal["jmap", "ics"],
        events: list[dict],
        out_dir: str,
        calendar_map: dict[str, str],
    ) -> None:
        """Writes the exported events in the specified format."""

        writers = {
            "jmap": cls._jmap,
            "ics": cls._ics,
        }

        if format not in writers:
            frappe.throw(_("Unsupported export format: {0}").format(format))

        writers[format](events, out_dir, calendar_map)

    @staticmethod
    def _jmap(events: list[dict], out_dir: str, calendar_map: dict[str, str]) -> None:
        """Writes the raw JSCalendar events and the calendar map (fully round-trippable)."""

        with open(os.path.join(out_dir, "events.json"), "w") as f:
            json.dump(events, f, indent=4)

        with open(os.path.join(out_dir, "calendars.json"), "w") as f:
            json.dump(calendar_map, f, indent=4)

    @staticmethod
    def _ics(events: list[dict], out_dir: str, calendar_map: dict[str, str]) -> None:
        """Writes one VCALENDAR file per calendar, mirroring mbox's one-file-per-mailbox layout."""

        from icalendar import Calendar

        def safe_name(name: str) -> str:
            return (
                "".join(c if c.isalnum() or c in (" ", "-", "_") else "_" for c in name).strip() or "calendar"
            )

        by_calendar: dict[str, list[dict]] = {}
        for event in events:
            calendar_ids = list((event.get("calendarIds") or {}).keys()) or ["__default__"]
            for calendar_id in calendar_ids:
                by_calendar.setdefault(calendar_id, []).append(event)

        used_names: set[str] = set()
        for calendar_id, calendar_events in by_calendar.items():
            calendar_name = calendar_map.get(calendar_id, "Calendar")
            cal = Calendar()
            cal.add("prodid", "-//Frappe Mail//Calendar Exchange//EN")
            cal.add("version", "2.0")
            cal.add("method", "PUBLISH")

            for event in calendar_events:
                categories = [
                    calendar_map[cid] for cid in (event.get("calendarIds") or {}) if cid in calendar_map
                ]
                for component in build_components(event, categories):
                    cal.add_component(component)

            cal.add_missing_timezones()

            file_name = safe_name(calendar_name)
            candidate = file_name
            suffix = 1
            while candidate in used_names:
                suffix += 1
                candidate = f"{file_name}_{suffix}"
            used_names.add(candidate)

            with open(os.path.join(out_dir, f"{candidate}.ics"), "wb") as f:
                f.write(cal.to_ical())


def get_exchange_client(
    user: str,
    account: str,
    ignore_permissions: bool = False,
) -> SuiteJMAPClient:
    """Returns an account-scoped JMAP client configured with the longer exchange timeouts."""

    return account_view(
        get_jmap_client(user, ignore_permissions=ignore_permissions, timeout=EXCHANGE_TIMEOUT), account
    )


def retry_stuck_calendar_exchanges() -> None:
    """Called by the scheduler to retry stuck calendar exchanges."""

    CE = frappe.qb.DocType("Calendar Exchange")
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
            frappe.get_doc("Calendar Exchange", exchange).retry()
        except Exception:
            frappe.db.rollback()
            log_error(
                module="Calendar",
                title=f"Failed to retry stuck Calendar Exchange {exchange}",
                message=frappe.get_traceback(),
            )


def clean_calendar_export_directories() -> None:
    """Called by the scheduler to clean up calendar export directories."""

    base = get_calendar_export_directory()
    for item in os.listdir(base):
        path = os.path.join(base, item)
        if os.path.isdir(path):
            if frappe.db.exists("Calendar Exchange", {"name": item, "status": "In Progress"}):
                continue
            shutil.rmtree(path, ignore_errors=True)
        else:
            os.remove(path)
