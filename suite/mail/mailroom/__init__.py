"""Client for Mailroom's tenant API, which holds the site's mail directory, and its connection.

The site never talks to Stalwart's management API itself: every directory change (domains,
accounts, groups, mailing lists) goes through Mailroom, which checks ownership and pushes to the
cluster.

Mail Settings holds the connection: Mailroom's URL and the site's tenant id and secret there. On a
site with Suite Cloud in its site config, Suite Cloud gives it, with the mail server's URL, and
nobody edits it. The site asks when the credentials are validated, when it has no connection, and
when Mailroom refuses the secret. The last two use the answer at once and save it in a job, since
a request can be a read or can roll back. A connection belongs to the Suite Cloud tenant that it
came from. The site config can change, so one that came from another tenant is never used.

On a site with no Suite Cloud value at all, an admin enters the connection, and Mailroom gives the
mail server's URL. Suite Cloud replaces an entered connection as soon as the site has it, and one
that Suite Cloud gave is never kept without it.
"""

from typing import Any, TypedDict

import frappe
import requests
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint
from frappe.utils.caching import request_cache
from frappe.utils.password import remove_encrypted_password, set_encrypted_password

from suite.mail import suite_cloud
from suite.mail.suite_cloud import SuiteCloudClient, SuiteCloudUnavailableError
from suite.mail.tenant_client import (
    MailNotConfiguredError,
    ServiceAddressError,
    ServiceCredentialsError,
    ServiceUnavailableError,
    TenantClient,
    is_credentials_refusal,
)
from suite.mail.utils import get_config, log_mail_error
from suite.suite_core import utils as suite_core_utils
from suite.suite_core.utils import (
    get_suite_cloud_config,
    has_suite_cloud_config,
    is_suite_cloud_configured,
    muted_messages,
    read_stored_secret,
    uses_suite_cloud_fake,
)

SETTINGS = "Mail Settings"
SECRET = "mail_tenant_secret"
CONNECTION_FIELDS = ("mailroom_url", "mail_tenant", SECRET, "mail_connection_source")
DIRECT = "Mail Settings"
RETRY_KEY = "suite:mailroom_connection_attempt"
RETRY_SECONDS = 60


class Connection(TypedDict):
    mailroom_url: str
    mail_tenant: str
    mail_tenant_secret: str
    mail_connection_source: str
    jmap_url: str | None


class MailroomUnavailableError(ServiceUnavailableError):
    pass


class MailroomCredentialsError(ServiceCredentialsError):
    pass


class MailroomAddressError(ServiceAddressError):
    pass


class MailroomClient(TenantClient):
    """A suspension here takes mail from the site's accounts (sign-in, sending, receiving) and its
    mail administration, but never suspends the site."""

    service = "Mailroom"
    set_in = "Mail Settings"
    api_prefix = "/api/v2/method/mailroom.api."
    unavailable = MailroomUnavailableError
    bad_credentials = MailroomCredentialsError
    bad_address = MailroomAddressError

    def __init__(self, connection: Connection) -> None:
        self.connection = connection
        super().__init__(
            connection["mailroom_url"],
            connection["mail_tenant"],
            connection["mail_tenant_secret"],
            verify_ssl=bool(cint(get_config("verify_ssl"))),
        )

    @property
    def suspended_message(self) -> str:
        return _("Mail is suspended for this site. Contact your administrator.")

    def send(self, method: str, params: dict[str, Any]) -> requests.Response:
        """Asks Suite Cloud once for a new secret when Mailroom refuses this one."""

        response = super().send(method, params)
        if not is_credentials_refusal(response):
            return response
        connection = _get_renewed(self.connection)
        if connection is None:
            return response
        self.connection = connection
        self.sign_in(connection["mailroom_url"], connection["mail_tenant"], connection["mail_tenant_secret"])
        return super().send(method, params)


def is_configured(raise_exception: bool = False) -> bool:
    """Whether the site has a mail directory: Suite Cloud's, or a connection entered in Mail Settings.

    Domains, accounts, groups, lists and signup need only this. The plan, a suspension of the whole
    site and Suite's own emails are Suite Cloud's alone.
    """
    if suite_core_utils.is_suite_cloud_configured():
        return True
    settings = frappe.get_cached_doc(SETTINGS)
    entered = settings.mail_tenant and settings.mail_connection_source == DIRECT
    if entered and not has_suite_cloud_config():
        return True
    if raise_exception:
        frappe.throw(_("This site has no mail directory. Connect Mailroom in Mail Settings, or Suite Cloud."))
    return False


@request_cache
def get_client() -> MailroomClient:
    """Raises ``MailroomUnavailableError`` while the site has no connection and cannot get one."""

    if uses_suite_cloud_fake():
        from suite.mail import dev_suite_cloud

        return dev_suite_cloud.DevSuiteCloud("mailroom")  # type: ignore[return-value]
    connection = _get_stored()
    if not (connection and connection["mail_connection_source"] == DIRECT):
        is_suite_cloud_configured(raise_exception=True)
    return MailroomClient(connection or _get_missing())


def fetch(cloud: SuiteCloudClient) -> Connection | None:
    """The connection as Suite Cloud gives it, or ``None`` when the tenant has no mail. Saves nothing
    and raises Suite Cloud's errors."""

    messages = list(frappe.local.message_log)
    try:
        answer = cloud.call("tenant.get_mail_settings")
    except MailNotConfiguredError:
        frappe.local.message_log = messages
        return None
    values = answer if isinstance(answer, dict) else {}
    url, tenant, secret = (values.get(key) for key in ("mailroom_url", "mail_tenant", SECRET))
    if not (url and tenant and secret):
        frappe.throw(_("Suite Cloud gave incomplete mail settings."), SuiteCloudUnavailableError)
    return {
        "mailroom_url": url,
        "mail_tenant": tenant,
        "mail_tenant_secret": secret,
        "mail_connection_source": _get_source(cloud.base_url, cloud.tenant),
        "jmap_url": values.get("jmap_url") or None,
    }


def refresh(replace_jmap_url: bool = True) -> Connection | None:
    """Asks Suite Cloud for the connection and saves it, with the mail server's URL. Without mail,
    the saved connection goes. Raises Suite Cloud's errors and then leaves what is saved."""

    connection = fetch(suite_cloud.get_client())
    _save(connection)
    if connection:
        _save_jmap_url(connection["jmap_url"], replace_jmap_url)
    frappe.cache.delete_value(RETRY_KEY)
    return connection


def refresh_job() -> None:
    """Keeps the mail server's URL that the site already uses. A failure is logged, and the next
    request that needs the connection asks again."""

    if not is_suite_cloud_configured() or uses_suite_cloud_fake():
        return
    try:
        refresh(replace_jmap_url=False)
    except Exception:
        frappe.db.rollback()
        log_mail_error("The mail connection could not be refreshed", frappe.get_traceback())


def prepare_settings(settings: Document) -> None:
    """Runs before Mail Settings is saved.

    Suite Cloud's connection stays as saved, whatever the form holds. Only a site with no Suite
    Cloud value takes the connection the form holds. Either way the mail server's URL is the
    connection's to give: with one, the form cannot change it.
    """

    fields = (*CONNECTION_FIELDS, "server_url")
    saved = frappe.db.get_value(SETTINGS, None, fields, as_dict=True) or {}
    jmap_url = None
    if has_suite_cloud_config():
        settings.update({field: saved.get(field) for field in CONNECTION_FIELDS})
    else:
        jmap_url = _prepare_direct(settings, saved)
    if jmap_url:
        settings.server_url = jmap_url
    elif settings.mail_tenant and _is_saved_connection(settings, saved):
        settings.server_url = saved.get("server_url")


def _is_saved_connection(settings: Document, saved: dict) -> bool:
    """A form sends the saved secret as asterisks, so any other value is a new one."""

    fields = ("mailroom_url", "mail_tenant", "mail_connection_source")
    kept_secret = settings.is_dummy_password(settings.get(SECRET) or "")
    return kept_secret and all(settings.get(field) == saved.get(field) for field in fields)


def _prepare_direct(settings: Document, saved: dict) -> str | None:
    """Takes the connection an admin entered, once Mailroom accepts it, and returns the mail
    server's URL that Mailroom gives for a new one. A saved connection that Suite Cloud gave goes
    unless its secret was entered again: an unchanged form still holds it, and it is that tenant's."""

    from_suite_cloud = saved.get("mail_tenant") and saved.get("mail_connection_source") != DIRECT
    if from_suite_cloud and settings.is_dummy_password(settings.get(SECRET) or ""):
        settings.update(dict.fromkeys(CONNECTION_FIELDS))
        return None

    settings.mailroom_url = (settings.mailroom_url or "").strip().rstrip("/")
    settings.mail_tenant = (settings.mail_tenant or "").strip()
    values = [settings.mailroom_url, settings.mail_tenant, settings.get(SECRET)]
    if any(values) and not all(values):
        frappe.throw(_("Set the Mailroom URL, Mail Tenant and Mail Tenant Secret together."))
    settings.mail_connection_source = DIRECT if all(values) else None

    if all(values) and not _is_saved_connection(settings, saved) and not _is_installing():
        return _get_checked(settings)
    return None


def _get_checked(settings: Document) -> str | None:
    """The mail server's URL as Mailroom gives it for an entered connection. Refused credentials
    are not saved. ``None`` when Mailroom cannot answer, with a warning: an outage must not block
    the save."""

    secret = settings.get(SECRET)
    if settings.is_dummy_password(secret):
        secret = read_stored_secret(settings, SECRET)
    connection: Connection = {
        "mailroom_url": settings.mailroom_url,
        "mail_tenant": settings.mail_tenant,
        "mail_tenant_secret": secret or "",
        "mail_connection_source": DIRECT,
        "jmap_url": None,
    }
    try:
        with muted_messages():
            answer = MailroomClient(connection).call("tenant.ping")
    except MailroomCredentialsError:
        frappe.throw(
            _("Mailroom rejected these credentials, so they were not saved."), MailroomCredentialsError
        )
    except Exception:
        log_mail_error("The Mailroom connection could not be checked", frappe.get_traceback())
        frappe.msgprint(
            _("Mailroom could not confirm this connection now. Check the JMAP URL once it can."),
            indicator="orange",
            alert=True,
        )
        return None
    return (answer or {}).get("jmap_url") or None


def _get_stored() -> Connection | None:
    settings = frappe.get_cached_doc(SETTINGS)
    source = DIRECT
    if has_suite_cloud_config():
        source = _get_source(*get_suite_cloud_config(("suite_cloud_url", "suite_cloud_tenant")))
    if not settings.mail_tenant or settings.mail_connection_source != source:
        return None
    secret = read_stored_secret(settings, SECRET)
    if not secret:
        return None
    return {
        "mailroom_url": settings.mailroom_url,
        "mail_tenant": settings.mail_tenant,
        "mail_tenant_secret": secret,
        "mail_connection_source": source,
        "jmap_url": None,
    }


def _get_missing() -> Connection:
    connection = _ask()
    if connection is None:
        frappe.throw(
            _(
                "This site is not connected to its mail service. Try again shortly, or contact your administrator."
            ),
            MailroomUnavailableError,
        )
    _enqueue_refresh()
    return connection


def _get_renewed(refused: Connection) -> Connection | None:
    """``None`` when Suite Cloud still gives the refused one: then the secret is not the problem.
    ``None`` as well for a connection an admin entered: there is nobody to ask."""

    if refused["mail_connection_source"] == DIRECT:
        return None
    connection = _ask()
    if connection is None:
        return None
    if all(connection[field] == refused[field] for field in ("mailroom_url", "mail_tenant", SECRET)):
        _wait()
        return None
    _enqueue_refresh()
    return connection


def _ask() -> Connection | None:
    """After an attempt that did not help, the site waits a minute, so that pages do not each wait
    for Suite Cloud."""

    if frappe.cache.get_value(RETRY_KEY, expires=True):
        return None
    try:
        with muted_messages():
            connection = fetch(suite_cloud.get_client())
    except Exception:
        log_mail_error("The mail connection could not be read", frappe.get_traceback())
        connection = None
    if connection is None:
        _wait()
    return connection


def _wait() -> None:
    frappe.cache.set_value(RETRY_KEY, 1, expires_in_sec=RETRY_SECONDS)


def _enqueue_refresh() -> None:
    frappe.enqueue(
        "suite.mail.mailroom.refresh_job", queue="short", job_id="suite-mail-connection", deduplicate=True
    )


def _save(connection: Connection | None) -> None:
    """The secret goes first, as when the form is saved, so that the two cannot deadlock."""

    if connection:
        set_encrypted_password(SETTINGS, SETTINGS, connection[SECRET], SECRET)
    else:
        remove_encrypted_password(SETTINGS, SETTINGS, SECRET)
    for field in CONNECTION_FIELDS:
        value = connection[field] if connection else None
        if value and field == SECRET:
            value = "*" * len(value)
        frappe.db.set_single_value(SETTINGS, field, value, update_modified=False)
    frappe.clear_document_cache(SETTINGS, SETTINGS)


def _save_jmap_url(jmap_url: str | None, replace: bool) -> None:
    """Mail Settings is not validated: its other values are not this change's to check."""

    if not jmap_url:
        return
    settings = frappe.get_doc("Mail Settings")
    current = (settings.server_url or "").rstrip("/")
    if current == jmap_url.rstrip("/") or (current and not replace):
        return
    settings.server_url = jmap_url
    settings.flags.ignore_validate = True
    settings.flags.ignore_mandatory = True
    settings.save(ignore_permissions=True)


def _get_source(url: str | None, tenant: str | None) -> str:
    return f"{tenant or ''} at {(url or '').strip().rstrip('/')}"


def _is_installing() -> bool:
    return bool(frappe.flags.in_migrate or frappe.flags.in_install or frappe.flags.in_patch)
