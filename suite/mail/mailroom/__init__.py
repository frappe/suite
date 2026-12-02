"""Client for Mailroom's tenant API, which holds the site's mail directory, and its connection.

The site never talks to Stalwart's management API itself: every directory change (domains,
accounts, groups, mailing lists) goes through Mailroom, which checks ownership and pushes to the
cluster.

Suite Cloud gives the site its connection: Mailroom's URL, the site's tenant id and secret there, and
the mail server's URL. The site asks when its Suite Cloud credentials are saved or validated, when it
has no connection, and when Mailroom refuses the secret. The last two use the answer at once and
save it in a job, since a request can be a read or can roll back. A connection belongs to the Suite
Cloud tenant that it came from. Credentials can also change in the site config, so one that came
from another tenant is never used.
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
from suite.mail.suite_cloud import SuiteCloudClient, SuiteCloudCredentialsError, SuiteCloudUnavailableError
from suite.mail.tenant_client import (
    MailNotConfiguredError,
    ServiceAddressError,
    ServiceCredentialsError,
    ServiceUnavailableError,
    TenantClient,
    is_credentials_refusal,
)
from suite.mail.utils import get_config, log_mail_error
from suite.suite_core.utils import (
    SUITE_CLOUD_CONFIG_KEYS,
    get_suite_cloud_config,
    is_suite_cloud_configured,
    muted_messages,
    read_stored_secret,
    uses_suite_cloud_fake,
)

SETTINGS = "Suite Settings"
SECRET = "mail_tenant_secret"
CONNECTION_FIELDS = ("mailroom_url", "mail_tenant", SECRET, "mail_connection_source")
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
    """A suspension here stops only the site's mail administration, never the site."""

    service = "Mailroom"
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


@request_cache
def get_client() -> MailroomClient:
    """Raises ``MailroomUnavailableError`` while the site has no connection and cannot get one."""

    if uses_suite_cloud_fake():
        from suite.mail import dev_suite_cloud

        return dev_suite_cloud.DevSuiteCloud("mailroom")  # type: ignore[return-value]
    is_suite_cloud_configured(raise_exception=True)
    return MailroomClient(_get_stored() or _get_missing())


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
    """Runs before Suite Settings is saved.

    New Suite Cloud credentials are checked, and refused ones are not saved. They replace the
    connection, or clear it when Suite Cloud cannot give one now: the old one is another tenant's.
    Otherwise the saved connection stays, whatever a form that was opened earlier holds.
    """

    if not _has_new_credentials(settings):
        saved = frappe.db.get_value(SETTINGS, None, CONNECTION_FIELDS, as_dict=True) or {}
        settings.update({field: saved.get(field) for field in CONNECTION_FIELDS})
        return

    settings.update(dict.fromkeys(CONNECTION_FIELDS))
    credentials = _get_credentials(settings)
    if not all(credentials) or uses_suite_cloud_fake() or _is_installing():
        return
    connection = _get_checked(suite_cloud.build_client(*credentials))
    if connection:
        settings.update({field: connection[field] for field in CONNECTION_FIELDS})
        settings.flags.jmap_url = connection["jmap_url"]


def finish_settings(settings: Document) -> None:
    """Runs after Suite Settings is saved."""

    frappe.cache.delete_value(RETRY_KEY)
    _save_jmap_url(settings.flags.pop("jmap_url", None), replace=True)


def _get_checked(cloud: SuiteCloudClient) -> Connection | None:
    """``None`` as well when Suite Cloud cannot answer, with a warning: it must not block the save
    that points the site at another Suite Cloud."""

    try:
        with muted_messages():
            return fetch(cloud)
    except SuiteCloudCredentialsError:
        frappe.throw(
            _("Suite Cloud rejected these credentials, so they were not saved."), SuiteCloudCredentialsError
        )
    except Exception:
        log_mail_error("The mail connection could not be read", frappe.get_traceback())
        frappe.msgprint(
            _("Suite Cloud could not confirm the mail settings now. The site asks again when it needs them."),
            indicator="orange",
            alert=True,
        )
    return None


def _get_stored() -> Connection | None:
    settings = frappe.get_cached_doc(SETTINGS)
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
            _("This site is not connected to its mail service. Try again shortly, or contact your provider."),
            MailroomUnavailableError,
        )
    _enqueue_refresh()
    return connection


def _get_renewed(refused: Connection) -> Connection | None:
    """``None`` when Suite Cloud still gives the refused one: then the secret is not the problem."""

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
    current = (settings.server_url or (frappe.conf.mail or {}).get("server_url") or "").rstrip("/")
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


def _has_new_credentials(settings: Document) -> bool:
    """A form sends the saved secret as asterisks, so any other value is a new one."""

    before = settings.get_doc_before_save() or {}
    if any(
        (before.get(field) or "") != (settings.get(field) or "")
        for field in ("suite_cloud_url", "suite_cloud_tenant")
    ):
        return True
    secret = settings.suite_cloud_secret or ""
    if settings.is_dummy_password(secret):
        return False
    return bool(secret or before.get("suite_cloud_secret"))


def _get_credentials(settings: Document) -> tuple[str, str, str]:
    """What the site will use once these settings are saved."""

    values = {field: settings.get(field) for field in SUITE_CLOUD_CONFIG_KEYS}
    if settings.is_dummy_password(values["suite_cloud_secret"] or ""):
        values["suite_cloud_secret"] = read_stored_secret(settings, "suite_cloud_secret")
    url, tenant, secret = (value or frappe.conf.get(field) or "" for field, value in values.items())
    return url, tenant, secret
