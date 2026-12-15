# Copyright (c) 2024, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import re
import socket
from email import message_from_string
from email.mime.multipart import MIMEMultipart
from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import add_to_date, get_datetime, now, time_diff_in_seconds
from frappe.utils.logging import delete_old_records_in_batches

from suite.mail.utils import get_config
from suite.mail.utils.dns import get_host_by_ip

SPAMD_RESPONSE_MAX_LENGTH = 64 * 1024


class SpamCheckLog(Document):
    @staticmethod
    def clear_old_logs(days=7) -> None:
        cutoff = get_datetime(add_to_date(now(), days=-days))
        delete_old_records_in_batches(frappe.db, "Spam Check Log", cutoff)

    def autoname(self) -> None:
        self.name = str(uuid7())


def scan_message(message: str, source_ip: str | None = None) -> dict[str, object]:
    """Scan the message with SpamAssassin and return the log fields without saving them."""

    source_ip = source_ip or frappe.local.request_ip
    source_host = get_host_by_ip(source_ip)
    config = get_config()
    spamd_host = config.get("spamd_host")
    spamd_port = config.get("spamd_port")

    if not all([spamd_host, spamd_port]):
        frappe.throw(_("Configure SpamAssassin (spamd) host and port to enable spam detection."))

    scanning_mode = config.get("spamd_scanning_mode", "Hybrid Approach")
    hybrid_scanning_threshold = config.get("spamd_hybrid_scanning_threshold", 2.0)
    started_at = now()
    response: str | None = None

    if scanning_mode == "Hybrid Approach":
        message_without_attachments = get_message_without_attachments(message)
        initial_response = query_spamd(spamd_host, spamd_port, message_without_attachments)
        if extract_spam_score(initial_response) < hybrid_scanning_threshold:
            response = initial_response
    elif scanning_mode == "Exclude Attachments":
        message = get_message_without_attachments(message)

    response = response or query_spamd(spamd_host, spamd_port, message)
    completed_at = now()
    return {
        "source_ip_address": source_ip,
        "source_host": source_host,
        "spamd_response": response[:SPAMD_RESPONSE_MAX_LENGTH],
        "spam_score": extract_spam_score(response),
        "scanning_mode": scanning_mode,
        "hybrid_scanning_threshold": hybrid_scanning_threshold,
        "started_at": started_at,
        "completed_at": completed_at,
        "duration": time_diff_in_seconds(completed_at, started_at),
    }


def create_spam_check_log(message: str, source_ip: str | None = None) -> SpamCheckLog:
    """Scan the message and persist one Spam Check Log row."""

    doc = frappe.new_doc("Spam Check Log")
    doc.update(scan_message(message, source_ip=source_ip))
    doc.insert(ignore_permissions=True)
    return doc


def get_message_without_attachments(message: str) -> str:
    """Returns the message without attachments"""

    parsed_message = message_from_string(message)
    message_without_attachments = MIMEMultipart()

    for header, value in parsed_message.items():
        message_without_attachments[header] = value

    for part in parsed_message.walk():
        if part.get_content_maintype() == "multipart":
            continue
        if part.get("Content-Disposition") is None:
            message_without_attachments.attach(part)

    return message_without_attachments.as_string()


def query_spamd(host: str, port: int, message: str) -> str:
    """Scans the message for spam"""

    try:
        with socket.create_connection((host, port), timeout=60) as sock:
            sock.settimeout(get_config("scan_message_timeout"))
            command = "SYMBOLS SPAMC/1.5\r\n\r\n"
            sock.sendall(command.encode("utf-8"))
            sock.sendall(message.encode("utf-8"))
            sock.shutdown(socket.SHUT_WR)

            response = ""
            while True:
                try:
                    data = sock.recv(4096)
                    if not data:
                        break
                    response += data.decode("utf-8")
                except TimeoutError:
                    frappe.throw(
                        _("Timed out waiting for response from SpamAssassin."),
                        title=_("Spam Detection Failed"),
                    )

    except ConnectionRefusedError:
        frappe.throw(
            _("Could not connect to SpamAssassin (spamd). Please ensure it's running on {0}:{1}").format(
                host, port
            ),
            title=_("Spam Detection Failed"),
        )

    if not response:
        error_steps = [
            _("1. Ensure the correct IP address is allowed to connect to SpamAssassin."),
            _(
                "2. Verify that the SpamAssassin service is running and accepting connections on port {0}."
            ).format(port),
            _("3. Review SpamAssassin logs for any unauthorized connection attempts or permission errors."),
        ]
        formatted_error_steps = "".join(f"<hr/>{step}" for step in error_steps)
        frappe.throw(
            _(
                "SpamAssassin did not return the expected response. This may indicate a permission issue or an unauthorized connection. Please check the following: {0}"
            ).format(formatted_error_steps),
            title=_("Spam Detection Failed"),
            wide=True,
        )

    return response


def extract_spam_score(spamd_response: str) -> float:
    """Extracts the spam score from the spamd response"""

    if match := re.search(r"Spam:.*?;\s*(-?\d+\.\d+)\s*/", spamd_response):
        return float(match.group(1))

    frappe.throw(_("Spam score not found in output."), title=_("Spam Detection Failed"))
