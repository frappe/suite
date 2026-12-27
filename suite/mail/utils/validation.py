import re
from datetime import UTC, datetime
from typing import Annotated

import frappe
from croniter import CroniterBadCronError, croniter
from frappe import _
from frappe.utils import cint, validate_email_address
from frappe.utils.caching import request_cache
from pydantic import AfterValidator
from pydantic_core import PydanticCustomError

from suite.mail.utils import get_config
from suite.mail.utils.dt import UTC_DATETIME_FORMAT

DOMAIN_NAME_PATTERN = re.compile(
    r"^(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))+$"
)


JMAP_ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,255}\Z")


def _jmap_id(value: str) -> str:
    if not JMAP_ID_PATTERN.fullmatch(value):
        raise PydanticCustomError("jmap_id", _("not a valid JMAP identifier"))
    return value


def _utc_z(value: str) -> str:
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise PydanticCustomError("utc_z", _("must be a UTC timestamp like 2026-01-31T09:30:00Z")) from None

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)

    return dt.astimezone(UTC).strftime(UTC_DATETIME_FORMAT)


JMAPId = Annotated[str, AfterValidator(_jmap_id)]
UtcZ = Annotated[str, AfterValidator(_utc_z)]


def is_domain_entry(value: str) -> bool:
    """Whether a screened value denotes a whole domain, i.e. is prefixed with '@' (e.g. '@example.com')."""

    return (value or "").startswith("@")


def matches_screened_value(email: str, value: str) -> bool:
    """Whether a sender's address is covered by a screened value: the exact address, or, for an
    '@domain' entry, any address at that domain or at one of its subdomains. A domain that only ends
    the same way ('evilexample.com' for '@example.com') is not covered."""

    email = (email or "").strip().lower()
    value = (value or "").strip().lower()
    if not email or not value:
        return False

    if is_domain_entry(value):
        domain = value[1:]
        host = email.rpartition("@")[2]
        return bool(domain) and (host == domain or host.endswith("." + domain))

    return email == value


def normalize_screened_value(value: str) -> str:
    """Normalise a screened value: trim it, and lowercase the domain of a '@domain' entry so that
    '@Example.com' and '@example.com' collapse to a single rule."""

    value = (value or "").strip()
    if is_domain_entry(value):
        return "@" + value[1:].strip().lower()

    return value


def validate_screened_value(value: str, raise_exception: bool = False) -> bool:
    """Validate a Screened Email Address value.

    A value is valid when it is either a full email address (e.g. "john@example.com") or a domain
    prefixed with '@' (e.g. "@example.com"), which screens every sender from that domain.
    """

    value = (value or "").strip()

    if is_domain_entry(value):
        is_valid = bool(DOMAIN_NAME_PATTERN.match(value[1:]))
    else:
        is_valid = bool(value) and bool(validate_email_address(value))

    if not is_valid and raise_exception:
        frappe.throw(
            _(
                "{0} is not a valid email address or domain. Enter an email address (e.g. john@example.com) "
                "or a domain prefixed with @ (e.g. @example.com)."
            ).format(frappe.bold(value or "''"))
        )

    return is_valid


def is_subaddressed_email(email: str, raise_exception: bool = False) -> bool:
    """Returns True if the email address contains subaddressing else False."""

    if re.search(r"[^@]+\+[^@]+@", email):
        if raise_exception:
            frappe.throw(_("Subaddressing is not allowed in the email address."))

        return True
    return False


def is_valid_email_for_domain(email: str, domain_name: str, raise_exception: bool = False) -> bool:
    """Returns True if the email domain matches with the given domain else False."""

    email_domain = email.split("@")[1]

    if email_domain != domain_name:
        if raise_exception:
            frappe.throw(
                _("Email domain {0} does not match with domain {1}.").format(
                    frappe.bold(email_domain), frappe.bold(domain_name)
                )
            )

        return False
    return True
