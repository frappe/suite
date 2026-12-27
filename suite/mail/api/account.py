import json
from datetime import timedelta
from typing import Literal

import frappe
from frappe import _
from frappe.utils import (
    cint,
    get_datetime,
    get_system_timezone,
    get_url,
    get_user_by_email,
    now_datetime,
)
from frappe.utils.data import sha256_hash

from suite.mail import classification, mailroom, resolve_business_user
from suite.mail.account_setup import InvitationClosed, WeakPassword
from suite.mail.api.mail import MAX_ATTACHMENT_SIZE, normalize_filter
from suite.mail.api.utils import get_avatar_url
from suite.mail.directory import get_domains
from suite.mail.doctype.identity.identity import fetch_identities
from suite.mail.doctype.mail_account_request.mail_account_request import (
    PLACEHOLDER_DOMAIN,
    otp_cache_key,
)
from suite.mail.doctype.participant_identity.participant_identity import fetch_participant_identities
from suite.mail.doctype.user_account.user_account import (
    get_account_apps,
    get_user_personal_jmap_account,
    is_jmap_account_belongs_to_user,
)
from suite.mail.notify import stored_categories
from suite.mail.signup import get_signup_domains
from suite.mail.utils import get_config, is_jmap_server_configured, log_mail_error
from suite.mail.utils.dt import to_utc_z
from suite.mail.utils.logger import log_admin_action
from suite.mail.utils.user import (
    can_use_mail,
    has_user_settings,
)
from suite.suite_core import suite_email
from suite.utils import user_context
from suite.utils.rate_limiter import dynamic_rate_limit
from suite.utils.user import RESERVED_USERS, is_suite_admin, is_system_manager

_SRV_SERVICE_MAP = {
    "_submissions": ("SMTP", "SSL/TLS"),
    "_submission": ("SMTP", "STARTTLS"),
    "_imaps": ("IMAP", "SSL/TLS"),
    "_imap": ("IMAP", "STARTTLS"),
    "_pop3s": ("POP3", "SSL/TLS"),
    "_pop3": ("POP3", "STARTTLS"),
}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def validate_email_assigned(email: str) -> None:
    """Checks if an address a visitor may sign up for is already assigned.

    Only addresses on the open signup domains are answered, so the check cannot be used to learn
    which other addresses have accounts.
    """

    _require_signup_domain(email.rpartition("@")[2])
    if frappe.db.exists("User", {"email": email}):
        frappe.throw(_("Username already taken."))


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def signup(username: str, domain: str, email: str) -> str:
    """Start a self-serve signup: record the request and email a verification code.

    Nothing is provisioned here. The caller proves ownership of the backup email via
    `verify_otp`, which releases the request key, and only `create_account` with that
    key creates the account.
    """

    _require_signup_domain(domain)

    with user_context("Administrator"):
        account_request = frappe.new_doc("Mail Account Request")
        account_request.account = f"{username}@{domain}"
        account_request.backup_email = email
        account_request.send_invite = 0
        account_request.flags.self_signup = True
        account_request.insert(ignore_permissions=True)

    account_request.set_otp()
    account_request.send_verification_email()
    return account_request.name


def _require_signup_domain(domain: str) -> None:
    if not frappe.db.get_single_value("Suite Settings", "allow_signup"):
        frappe.throw(_("Signup is disabled."))

    if domain not in get_signup_domains():
        frappe.throw(_("Domain {0} is not allowed for signup.").format(domain))


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def resend_otp(account_request: str) -> None:
    """Resend OTP to the user"""

    if not frappe.db.get_single_value("Suite Settings", "allow_signup"):
        frappe.throw(_("Signup is disabled."))

    doc = frappe.get_doc("Mail Account Request", account_request)
    if doc.is_verified or doc.invited_by:
        frappe.throw(_("Verification code cannot be resent for this request."), frappe.PermissionError)
    doc.validate_expired()
    doc.set_otp()
    doc.save(ignore_permissions=True)
    doc.send_verification_email()


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def verify_otp(account_request: str, otp: str) -> str:
    """Verify the OTP and return the request key"""

    otp_hash = frappe.cache.get_value(otp_cache_key(account_request), expires=True)
    if not otp_hash or otp_hash != sha256_hash(otp):
        frappe.throw(_("Invalid OTP. Please try again."))

    frappe.cache.delete_value(otp_cache_key(account_request))
    return frappe.db.get_value("Mail Account Request", account_request, "request_key")


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
@dynamic_rate_limit()
def get_account_request(request_key: str) -> dict | None:
    """Return the account request details and who is inviting."""

    if name := frappe.db.get_value("Mail Account Request", {"request_key": request_key}):
        doc = frappe.get_doc("Mail Account Request", name)
        return {
            "backup_email": doc.backup_email,
            "account": doc.account,
            "is_verified": doc.is_verified,
            "is_expired": cint(doc.is_expired),
            "is_admin": cint(doc.is_admin),
            "sets_up_site": cint(
                doc.is_admin and not frappe.db.get_single_value("Suite Settings", "is_onboarded")
            ),
            "expires_at": to_utc_z(doc.expires_at),
            **doc.invitation,
        }


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
@dynamic_rate_limit()
def get_account_setup_options(request_key: str) -> dict:
    """Returns the locale and time zone choices for the invite setup form.

    Gated on a pending request key: the choices come from the Stalwart schema, so they are not served
    to arbitrary callers.
    """

    from suite.mail.directory import get_account_metadata

    account_request = frappe.db.get_value(
        "Mail Account Request",
        {"request_key": request_key},
        ["is_verified", "expires_at"],
        as_dict=True,
    )
    if (
        not account_request
        or account_request.is_verified
        or (account_request.expires_at and get_datetime(account_request.expires_at) < now_datetime())
    ):
        frappe.throw(_("This request has expired. Please create a new one."), InvitationClosed)

    return get_account_metadata()


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def create_account(
    request_key: str,
    first_name: str,
    last_name: str,
    password: str,
    locale: str | None = None,
    time_zone: str | None = None,
) -> None:
    """Create a new mail account"""

    account_request = frappe.get_last_doc("Mail Account Request", {"request_key": request_key})
    from suite.suite_core.storage import state

    state(lock=True)
    frappe.db.get_value("Mail Account Request", account_request.name, "name", for_update=True)
    account_request.reload()
    if account_request.request_key != request_key:
        frappe.throw(_("This invitation link has been replaced"), InvitationClosed)
    if account_request.is_verified:
        frappe.throw(_("This invitation has already been accepted"), InvitationClosed)
    account_request.validate_expired()
    _require_strong_password(password, (first_name, last_name, account_request.account))
    account_request.is_verified = 1
    account_request.save(ignore_permissions=True)

    if account_request.account:
        from suite.mail.directory import get_account_metadata

        options = get_account_metadata()
        locales = {option["value"] for option in options["locales"]}
        zones = {option["value"] for option in options["time_zones"]}
        locale = locale if locale in locales else "en-US"
        site_zone = get_system_timezone()
        time_zone = time_zone if time_zone in zones else site_zone if site_zone in zones else "UTC"
        with user_context("Administrator"):
            account_request.create_account(first_name, last_name, password, locale, time_zone)


def _require_strong_password(password: str, user_data: tuple) -> None:
    """Refuse a weak password before setup starts, so the form says why.

    Creating the User checks it too, but inside the Drive stage, where a weak password would read
    as a failed Drive setup (suite.mail.account_setup).
    """
    from frappe.core.doctype.user.user import test_password_strength

    feedback = test_password_strength(password, user_data=user_data).get("feedback")
    if feedback and not feedback.get("password_policy_validation_passed"):
        reasons = [feedback.get("warning"), *feedback.get("suggestions", [])]
        sentences = [
            reason if reason.endswith((".", "!", "?")) else reason + "." for reason in reasons if reason
        ]
        frappe.throw(" ".join(sentences) or _("Choose a stronger password."), WeakPassword)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def get_user_info() -> dict | None:
    """Returns user information."""

    user = frappe.session.user
    if user == "Guest":
        return None

    if not has_user_settings(user):
        user_settings = frappe.new_doc("User Settings")
        user_settings.user = user
        user_settings.insert(ignore_permissions=True)

    USER = frappe.qb.DocType("User")
    USER_SETTINGS = frappe.qb.DocType("User Settings")

    result = (
        frappe.qb.from_(USER)
        .join(USER_SETTINGS)
        .on(USER.name == USER_SETTINGS.user)
        .select(
            USER.name,
            USER.email,
            USER.enabled,
            USER.user_image,
            USER.full_name,
            USER.first_name,
            USER.last_name,
            USER.user_type,
            USER.username,
            USER.api_key,
            USER.time_zone,
            USER_SETTINGS.group_by_date,
            USER_SETTINGS.show_reading_pane,
            USER_SETTINGS.undo_send_period,
            USER_SETTINGS.all_mail_tab,
            USER_SETTINGS.notify_categories,
            USER_SETTINGS.notify_unknown_senders,
            USER_SETTINGS.name.as_("user_settings"),
        )
        .where(USER.name == user)
    ).run(as_dict=True)

    if not result:
        return None

    data = result[0]

    data.time_zone = data.time_zone or get_system_timezone()
    data.system_time_zone = get_system_timezone()

    data.is_suite_admin = is_suite_admin(user)
    data.is_system_manager = is_system_manager(user)
    data.is_jmap_configured = can_use_mail(user)
    data.max_attachment_size = MAX_ATTACHMENT_SIZE
    data.email_classification = classification.is_enabled()
    split, chosen = classification.chosen_tabs(user)
    data.split_inbox = int(split)
    data.inbox_tabs = [tab.value for tab in chosen]
    data.notify_categories = [category.value for category in stored_categories(data.notify_categories)]
    data.has_mail_directory = (data.is_suite_admin or data.is_system_manager) and mailroom.is_configured()
    data.accounts = frappe.db.get_all("User Account", {"user": user}, ["account"])
    personal = get_user_personal_jmap_account(user) if data.is_jmap_configured else None
    apps = get_account_apps(user) if data.is_jmap_configured else {}

    settings_by_account = {
        s["name"]: s
        for s in frappe.get_all(
            "JMAP Account",
            filters={"name": ["in", [account["account"] for account in data.accounts]]},
            fields=[
                "name",
                "_name",
                "is_personal",
                "default_outgoing_email",
                "enable_screening",
                "block_remote_images",
                "on_block_old_mail",
            ],
        )
    }
    for account in data.accounts:
        settings = settings_by_account.get(account["account"])
        account["id"] = account["account"]
        account["_name"] = settings["_name"] if settings else None
        account["is_personal"] = account["account"] == personal
        account["in_mail"] = apps.get(account["account"], {}).get("mail", True)
        account["in_calendar"] = apps.get(account["account"], {}).get("calendar", True)
        account["jmap_account"] = settings["name"] if settings else None
        account["default_outgoing_email"] = settings["default_outgoing_email"] if settings else None
        account["enable_screening"] = bool(settings["enable_screening"]) if settings else False
        account["block_remote_images"] = bool(settings["block_remote_images"]) if settings else True
        account["on_block_old_mail"] = (settings["on_block_old_mail"] if settings else None) or "Ask"

    data.user_image = data.user_image or get_avatar_url(data.email)

    return data


@frappe.whitelist()
def get_mail_client_config() -> list[dict]:
    """Returns the SMTP/IMAP/POP endpoints for connecting third-party mail clients.

    Resolution order:
    1. Master switch off -> nothing.
    2. Endpoints entered by the admin in Mail Settings.
    3. Fallback: parse the user's domain DNS SRV records (if Stalwart is configured).
    """

    settings = frappe.get_cached_doc("Mail Settings")
    if not settings.show_mail_client_config:
        return []

    if settings.mail_client_configurations:
        return [
            {
                "protocol": row.protocol,
                "hostname": row.hostname,
                "port": row.port,
                "connection_security": row.connection_security,
            }
            for row in settings.mail_client_configurations
        ]

    if mailroom.is_configured():
        return _get_client_config_from_dns()

    return []


@frappe.whitelist()
def get_calendar_client_config() -> dict:
    """Returns the CalDAV connection details for connecting third-party calendar clients.

    CalDAV is served by the JMAP server over HTTP, so the endpoints derive from the configured
    server URL rather than DNS: autodiscovery at /.well-known/caldav and the account's calendars
    at /dav/cal/<account_name>, where the account name is the user's Stalwart login.
    See https://stalw.art/docs/collaboration/calendar/#accessing-calendars.
    """

    settings = frappe.get_cached_doc("Mail Settings")
    if not settings.show_calendar_client_config or not is_jmap_server_configured():
        return {}

    username = frappe.db.get_value("User Settings", {"user": frappe.session.user}, "username")
    if not username:
        return {}

    server_url = get_config("server_url").rstrip("/")
    return {
        "server_url": server_url,
        "calendar_url": f"{server_url}/dav/cal/{username}",
        "username": username,
    }


def _get_client_config_from_dns() -> list[dict]:
    """Derives mail-client endpoints from the domain DNS SRV records.

    Best-effort: on any failure (Stalwart unreachable, malformed zone file) the error is
    logged and an empty list is returned so the Advanced tab degrades gracefully.
    """

    try:
        from suite.mail.mailroom import get_client

        domains = get_domains()
        if not domains:
            return []

        config = []

        records = get_client().call("mail.domains.get_dns_records", domain=domains[0]["domain"])["records"]

        for record in records:
            if record["type"] != "SRV" or not record.get("value") or record["value"] == ".":
                continue

            mapping = _SRV_SERVICE_MAP.get(record["host"].split(".")[0])
            if not mapping:
                continue

            protocol, connection_security = mapping
            config.append(
                {
                    "protocol": protocol,
                    "hostname": record["value"].rstrip("."),
                    "port": cint(record.get("port")),
                    "connection_security": connection_security,
                }
            )

        return config
    except Exception:
        log_mail_error(
            title=_("Failed to derive mail client config from DNS"), message=frappe.get_traceback()
        )
        return []


def get_own_address(user: str) -> str:
    """Return the user's email, or their business address when the email is only a placeholder, or their ID.

    A member given a reused address has a placeholder: the address is still the earlier user's email.
    """

    address = frappe.db.get_value("User", user, "email") or user
    if address.endswith(f"@{PLACEHOLDER_DOMAIN}"):
        return frappe.db.get_value("User Settings", {"user": user}, "username") or address
    return address


def get_backup_email(user: str) -> str:
    """Return backup email for a user or the user's own address if backup doesn't exist"""

    if backup_email := frappe.db.get_value("User Settings", {"user": user}, "backup_email"):
        return backup_email

    if frappe.db.exists("User", user):
        return get_own_address(user)

    frappe.throw(_("User {0} does not exist.").format(frappe.bold(user)))


def set_reset_password_key(user: str) -> str:
    """Generate and store a reset password key for a user"""

    key = frappe.generate_hash()
    hashed_key = sha256_hash(key)
    frappe.db.set_value(
        "User",
        user,
        {"reset_password_key": hashed_key, "last_reset_password_key_generated_on": now_datetime()},
    )
    return key


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def send_reset_password_link(user: str) -> None:
    """Send reset password link to the user, given by their business address, email or ID.

    The public "forgot password" form calls this, so it answers the same way whether or not the
    account exists and never returns where the link went: either would tell a stranger which
    addresses have accounts. A failure to send is logged, and only a Suite Admin is told of it.
    A disabled user gets no link, as they could not sign in with it. Nor does Administrator, whose
    password is only ever reset from the server.
    """

    user_id = resolve_business_user(user) or get_user_by_email(user) or user

    if frappe.session.user != user_id:
        log_admin_action("send reset password link", user)

    user_row = frappe.db.get_value("User", user_id, ["name", "enabled"])
    if not user_row or not user_row[1] or user_row[0] in RESERVED_USERS:
        return
    user_id = user_row[0]

    email = get_backup_email(user_id)
    key = set_reset_password_key(user_id)

    link = get_url("/mail/reset-password/" + key)
    printed = len(frappe.local.message_log)
    try:
        suite_email.send(
            "password-reset",
            email,
            {"link": link},
            local={"subject": _("Reset Password"), "template": "reset_password", "args": {"link": link}},
        )
    except Exception:
        if is_suite_admin(frappe.session.user):
            raise
        log_mail_error(_("Password reset email was not sent"), frappe.get_traceback())
        del frappe.local.message_log[printed:]


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def get_user_for_reset_password_key(key: str) -> str | None:
    """Return the address of the user a reset password key belongs to, or their ID if they have none."""

    hashed_key = sha256_hash(key)
    row = frappe.db.get_value(
        "User",
        {"reset_password_key": hashed_key},
        ["name", "last_reset_password_key_generated_on"],
        as_dict=True,
    )
    if not row:
        return None
    expiry = cint(frappe.get_system_settings("reset_password_link_expiry_duration"))
    if (
        expiry
        and row.last_reset_password_key_generated_on
        and now_datetime()
        > get_datetime(row.last_reset_password_key_generated_on) + timedelta(seconds=expiry)
    ):
        return None
    return get_own_address(row.name)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def create_mail_import(
    account: str,
    format: Literal["eml", "jmap", "mbox", "maildir", "maildir-nested"],
    file: str,
    mailbox: str | None = None,
    seen: bool = False,
) -> None:
    """Creates mail exchange of operation import"""

    doc = frappe.new_doc("Mail Exchange")
    doc.user = frappe.session.user
    doc.account = account
    doc.operation = "Import"
    doc.import_format = format
    doc.import_file = file
    if format in ["eml", "maildir", "mbox"] and mailbox:
        doc.import_metadata = json.dumps({"mailboxIds": {mailbox: True}, "keywords": {"$seen": seen}})
    doc.insert()
    doc.submit()


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def create_mail_export(
    account: str,
    format: Literal["jmap", "mbox", "maildir", "maildir-nested"],
    archive_type: Literal[".zip", ".tgz", ".tar.gz"],
    sort: Literal["Received At (ASC)", "Received At (DESC)"],
    limit: int | None = None,
    filter: dict | None = None,
) -> None:
    """Creates mail exchange of operation export"""

    doc = frappe.new_doc("Mail Exchange")
    doc.user = frappe.session.user
    doc.account = account
    doc.operation = "Export"
    doc.export_format = format
    doc.export_archive_type = archive_type
    doc.export_sort = sort
    doc.export_limit = limit
    if filter:
        filter = {k: v for k, v in filter.items() if v}
        if filter:
            doc.export_filter = json.dumps(normalize_filter(filter))
    doc.insert()
    doc.submit()


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def create_calendar_import(
    account: str,
    format: Literal["ics", "jmap"],
    file: str,
    calendar: str | None = None,
) -> None:
    """Creates calendar exchange of operation import"""

    doc = frappe.new_doc("Calendar Exchange")
    doc.user = frappe.session.user
    doc.account = account
    doc.operation = "Import"
    doc.import_format = format
    doc.import_file = file
    if calendar:
        doc.import_metadata = json.dumps({"calendarIds": {calendar: True}})
    doc.insert()
    doc.submit()


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def create_calendar_export(
    account: str,
    format: Literal["ics", "jmap"],
    archive_type: Literal[".zip", ".tgz", ".tar.gz"],
    sort: Literal["Start (ASC)", "Start (DESC)"],
    limit: int | None = None,
    filter: dict | None = None,
) -> None:
    """Creates calendar exchange of operation export"""

    doc = frappe.new_doc("Calendar Exchange")
    doc.user = frappe.session.user
    doc.account = account
    doc.operation = "Export"
    doc.export_format = format
    doc.export_archive_type = archive_type
    doc.export_sort = sort
    doc.export_limit = limit
    if filter:
        filter = {k: v for k, v in filter.items() if v}
        if normalized := normalize_calendar_filter(filter):
            doc.export_filter = json.dumps(normalized)
    doc.insert()
    doc.submit()


def normalize_calendar_filter(filter: dict) -> dict:
    """Normalize a calendar export filter into a JMAP CalendarEvent/query FilterCondition."""

    from suite.mail.utils.dt import normalize_utc_z

    normalized = {}
    if title := filter.get("title"):
        normalized["title"] = title
    if in_calendar := filter.get("inCalendar"):
        normalized["inCalendar"] = in_calendar
    for key in ("after", "before"):
        if value := filter.get(key):
            normalized[key] = normalize_utc_z(value)

    return normalized


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def create_contacts_import(
    account: str,
    format: Literal["vcf", "jmap"],
    file: str,
    address_book: str | None = None,
) -> None:
    """Creates contacts exchange of operation import"""

    doc = frappe.new_doc("Contacts Exchange")
    doc.user = frappe.session.user
    doc.account = account
    doc.operation = "Import"
    doc.import_format = format
    doc.import_file = file
    if address_book:
        doc.import_metadata = json.dumps({"addressBookIds": {address_book: True}})
    doc.insert()
    doc.submit()


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def create_contacts_export(
    account: str,
    format: Literal["jmap", "vcf"],
    archive_type: Literal[".zip", ".tgz", ".tar.gz"],
    limit: int | None = None,
    filter: dict | None = None,
) -> None:
    """Creates contacts exchange of operation export"""

    doc = frappe.new_doc("Contacts Exchange")
    doc.user = frappe.session.user
    doc.account = account
    doc.operation = "Export"
    doc.export_format = format
    doc.export_archive_type = archive_type
    doc.export_limit = limit
    if filter:
        filter = {k: v for k, v in filter.items() if v}
        if normalized := normalize_contacts_filter(filter):
            doc.export_filter = json.dumps(normalized)
    doc.insert()
    doc.submit()


def normalize_contacts_filter(filter: dict) -> dict:
    """Normalize a contacts export filter into a JMAP ContactCard/query FilterCondition."""

    normalized = {}
    if text := filter.get("text"):
        normalized["text"] = text
    if name := filter.get("name"):
        normalized["name"] = name
    if email := filter.get("email"):
        normalized["email"] = email
    if in_address_book := filter.get("inAddressBook"):
        normalized["inAddressBook"] = in_address_book

    return normalized


@frappe.whitelist()
def is_push_notification_relay_enabled() -> bool:
    return frappe.db.get_single_value("Push Notification Settings", "enable_push_notification_relay")


@frappe.whitelist()
def get_quota(account: str) -> dict:
    """Return quota usage for the user"""

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    result = {
        "disk_quota": 0,
        "used_quota": 0,
        "used_percentage": 0,
    }

    for quota in frappe.db.get_all("Quota", {"account": account}):
        if scope := quota["scope"]:
            if scope == "account":
                result["disk_quota"] = quota["hard_limit"]
                result["used_quota"] = quota["used"]

                if result["disk_quota"] > 0:
                    result["used_percentage"] = (result["used_quota"] / result["disk_quota"]) * 100

                break

    return result


@frappe.whitelist()
def get_identities(account: str) -> list[dict]:
    """Return the email identities for the user"""

    return fetch_identities(account, page=1, limit=100)


@frappe.whitelist()
def get_participant_identities(account: str) -> list[dict]:
    """Return the calendar participant identities for the user"""

    return fetch_participant_identities(account, page=1, limit=100)


@frappe.whitelist(methods=["POST"])
def set_signature(identity: str, signature: str) -> None:
    """Set the email signature for an identity"""

    doc = frappe.get_doc("Identity", identity)
    doc.html_signature = signature
    doc.set_text_signature()
    doc.db_update()
