"""Mail's provider and administration interfaces used by Suite composition.

Suite Core calls is_configured before choosing its local Email Account path, then calls
send_email for configured Suite Cloud delivery. The provider preserves Suite Cloud's response
and exception types; Core owns first-party notification retries and transaction timing.
"""

from collections.abc import Mapping
from typing import Any, Literal

MailService = Literal["available", "unavailable", "suspended"]


def render_plain_text(html: str) -> str:
    """Render the plain-text alternative for an HTML email, preserving link destinations."""
    from suite.mail.utils.html_to_text import html_to_text

    return html_to_text(html)


def is_configured() -> bool:
    """Return whether this site has the Suite Cloud credentials required for email delivery."""
    from suite.suite_core.utils import is_suite_cloud_configured

    return is_suite_cloud_configured()


def is_directory_configured() -> bool:
    """Return whether this site has a mail directory, so admins manage accounts and domains here."""
    from suite.mail import mailroom

    return mailroom.is_configured()


def is_server_configured() -> bool:
    """Return whether this site knows its mail server, so people can have Mail accounts at all."""
    from suite.mail.utils import is_jmap_server_configured

    return is_jmap_server_configured()


def personal_account(user: str) -> str | None:
    """The user's own mail account, where their own mail and calendars are, or None without one.

    An account someone else shared with the user, or a team's, is not it.
    """
    from suite.mail.doctype.user_account.user_account import get_user_personal_jmap_account

    return get_user_personal_jmap_account(user)


def can_read_mail(user: str) -> bool:
    """Whether the user can open any mailbox in Suite, their own or a shared one."""
    from suite.mail.doctype.user_account.user_account import get_user_jmap_accounts
    from suite.mail.utils.user import can_use_mail

    return can_use_mail(user) or bool(get_user_jmap_accounts(user))


def account_owner(account: str) -> str | None:
    """The enabled user who owns a personal mail account, or None when there is none to act as.

    A team account has no owner, and someone the account is only shared with is not it.
    """
    import frappe

    from suite.mail.doctype.user_account.user_account import get_enabled_account_user

    if not frappe.db.get_value("JMAP Account", account, "is_personal"):
        return None
    return get_enabled_account_user(account)


def send_email(email_type: str, recipient: str, params: Mapping[str, Any], request_key: str) -> None:
    """Ask Suite Cloud to send one first-party email from its named template."""
    import frappe
    from frappe import _

    from suite.mail import suite_cloud
    from suite.suite_core.suite_email import EmailNotSentError

    result = suite_cloud.get_client().call(
        "email.send_email",
        email_type=email_type,
        recipient=recipient,
        params=params,
        request_key=request_key,
    )
    if result["status"] != "Sent":
        frappe.throw(
            _("The email to {0} was not sent: {1}").format(recipient, result.get("error")), EmailNotSentError
        )


def storage_measurements(previous: dict, *, refresh: bool = False) -> dict:
    from suite.mail.storage import measurements

    return measurements(previous, refresh=refresh)


def refresh_storage() -> None:
    """Measure Mail usage and the site allowance that are due, and save them for Drive admission.

    Holds no storage lock during provider calls, and saves nothing over a change made meanwhile.
    """
    from suite.mail.storage import refresh

    refresh()


def require_account_ready(user: str, *, onboarding: bool = False) -> None:
    """Refuse activation without a configured, provisioned business Mail account."""
    import frappe
    from frappe import _

    from suite.mail.directory import get_account_email
    from suite.mail.mailroom import get_client
    from suite.mail.utils.user import is_jmap_configured
    from suite.suite_core.account_state import read

    email = get_account_email(user)
    if not email or not is_jmap_configured(user):
        frappe.throw(_("Set up this user's Mail account before reactivation"))
    if onboarding:
        lifecycle = read(user, for_update=True)
        if lifecycle and (lifecycle.get("status") != "Active" or lifecycle.get("must_change_password")):
            frappe.throw(_("Finish setting up your business Mail account before completing onboarding"))
    account = get_client().call("mail.accounts.get_account", email=email)
    if account.get("email") != email:
        frappe.throw(_("The provider has not confirmed this user's Mail account"))
    if onboarding:
        if not account.get("enabled"):
            frappe.throw(_("An enabled business Mail account is required to complete onboarding"))
        domain = get_client().call("mail.domains.get_domain", domain=email.rsplit("@", 1)[1])
        if not domain.get("enabled") or not domain.get("is_verified"):
            frappe.throw(_("A ready, verified business Mail domain is required to complete onboarding"))


def administer_account(action: str, **arguments) -> dict:
    """Authorized business account workflows; secrets appear only in fresh mutation responses."""
    from suite.mail import account_lifecycle as workflows

    handlers = {
        "replace_temporary": workflows.replace_temporary_password,
        "recreate": workflows.recreate,
        "delete": workflows.delete,
        "onboarding_options": workflows.onboarding_options,
        "onboard": workflows.provision_first_admin,
    }
    from suite.suite_core.audit import record

    target = arguments.get("user") or arguments.get("address")
    try:
        result = handlers[action](**arguments)
    except Exception:
        record(action, target, "failed")
        raise
    if action != "onboarding_options":
        record(action, target, "failed" if result.get("success") is False else "completed")
    return result


def forget_local_account(user: str) -> None:
    """Drop this site's copy of the user's own account once the mail server no longer has it."""
    from suite.mail import account_lifecycle

    account_lifecycle.forget_local_account(user)


def provider_health(*, refresh: bool = False, domains: bool = False) -> dict:
    """Report provider connectivity/suspension without treating outages as suspension.

    ``mail_service`` says whether Mailroom answers for the site. Only ``domains`` asks it, so the
    access gate never waits on Mailroom; otherwise it is ``None``.
    """
    from suite.mail.health import status

    return status(refresh=refresh, domains=domains)


def administration_invitation_count() -> int:
    """Count still-valid pending provider invitations, including those outside a list page."""
    import frappe
    from frappe.utils import now_datetime

    from suite.suite_core.administration import require_admin

    require_admin()
    return frappe.db.count(
        "Mail Account Request", {"is_verified": 0, "send_invite": 1, "expires_at": [">", now_datetime()]}
    )


def administration_accounts() -> list[dict]:
    """Expose local business-address attribution for migration and access policy."""
    import frappe

    from suite.suite_core.administration import require_admin

    require_admin()
    return frappe.get_all("User Settings", filters={"username": ["is", "set"]}, fields=["user", "username"])


def resolve_business_user(address: str) -> str | None:
    """Resolve an authenticated transport's submitted business address to its current holder."""
    import frappe

    if not is_directory_configured():
        return None
    return frappe.db.get_value("User Settings", {"username": address.strip().lower()}, "user")


def account_client(account: str):
    """A JMAP client for the session user's view of `account`."""
    from suite.mail.jmap import get_account_client

    return get_account_client(account)


def default_identity(account: str) -> str | None:
    """The address the session user sends from in `account`, or None without one."""
    from suite.mail.jmap import get_default_participant_identity

    return get_default_participant_identity(account)


def set_error_message(error) -> str:
    """A readable reason for a JMAP set error."""
    from suite.mail.jmap import format_set_error

    return format_set_error(error)


def queue_raw_message(
    *, user: str, account: str, from_name: str | None, from_email: str, to: str, raw_message: str
) -> None:
    """Queue a ready-made RFC 5322 message from `account` to one address, sent in the background."""
    from suite.mail.doctype.mail_queue.mail_queue import MailQueue

    MailQueue._create(
        user=user,
        account=account,
        from_name=from_name,
        from_email=from_email,
        recipients=[{"display_name": None, "email": to, "type": "To"}],
        raw_message=raw_message,
        via_api=True,
        delivery_mode="Enqueue",
        destroy_after_submit=True,
    )


def ask_suite_cloud(method: str) -> tuple[Any, str]:
    """Call one ``tenant.*`` method of Suite Cloud for another product, such as Meet's settings.

    Returns the answer, or None when Suite Cloud says the tenant does not have that product yet,
    and the Suite Cloud tenant the answer belongs to. Raises Suite Cloud's other errors.
    """
    import frappe

    from suite.mail import suite_cloud
    from suite.mail.tenant_client import MeetNotConfiguredError

    client = suite_cloud.get_client()
    source = f"{client.tenant or ''} at {(client.base_url or '').strip().rstrip('/')}"
    messages = list(frappe.local.message_log)
    try:
        return client.call(method), source
    except MeetNotConfiguredError:
        frappe.local.message_log = messages
        return None, source
