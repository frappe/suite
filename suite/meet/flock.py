"""The site's connection to Flock, the media platform that runs Meet calls.

Meet Settings holds it: Flock's URL, and the site's project there with its secret. Suite Cloud gives
it (``tenant.get_meet_settings``), and nobody edits it. The site asks when its Suite Cloud credentials
are validated, when it has no connection, and when Flock refuses the secret. The last two use the
answer at once and save it in a job, since a request can be a read or can roll back. Like the mail
connection, one that came from another Suite Cloud tenant is never used.

Flock refuses a replaced secret with ``invalid_credentials``. The call is then made again once with
the secret Suite Cloud gives now, so a rotation never reaches the person in the call.
"""

import secrets
from typing import Any, TypedDict

import frappe
import requests
from frappe import _
from frappe.utils.password import remove_encrypted_password, set_encrypted_password

from suite import mail
from suite.suite_core.utils import (
    get_suite_cloud_config,
    has_suite_cloud_config,
    is_suite_cloud_configured,
    muted_messages,
    read_stored_secret,
)

SETTINGS = "Meet Settings"
SECRET = "flock_secret"
WEBHOOK_SECRET = "flock_webhook_secret"
CONNECTION_FIELDS = ("flock_url", "flock_project", SECRET, "flock_connection_source")
RETRY_KEY = "suite:flock_connection_attempt"
RETRY_SECONDS = 60
TIMEOUT = (2, 5)


class Connection(TypedDict):
    flock_url: str
    flock_project: str
    flock_secret: str
    flock_connection_source: str


class FlockUnavailableError(frappe.ValidationError):
    """Flock or the site's connection to it is not available now."""


class FlockRefusedError(frappe.PermissionError):
    """Flock refused the call; ``code`` says why, such as ``project_suspended``."""

    def __init__(self, code: str, status: int) -> None:
        super().__init__(_("Flock refused the call: {0}").format(code))
        self.code = code
        self.status = status


class FlockClient:
    def __init__(self, connection: Connection) -> None:
        self.connection = connection

    def call(self, operation: str, payload: dict[str, Any] | None = None) -> dict:
        """``POST /v1/<operation>`` with the site's secret, or ``GET`` without a payload. Asks Suite
        Cloud once for a new secret when Flock refuses this one, and makes the same call again."""

        status, body = self.send(operation, payload)
        if status == 403 and body.get("code") == "invalid_credentials":
            connection = _get_renewed(self.connection)
            if connection is not None:
                self.connection = connection
                status, body = self.send(operation, payload)
        if status == 200:
            return body
        code = body.get("code") if isinstance(body.get("code"), str) else None
        if status >= 500 or not code or code == "control_unavailable":
            raise FlockUnavailableError(_("The meeting media service is unavailable. Try again shortly."))
        raise FlockRefusedError(code, status)

    def send(self, operation: str, payload: dict[str, Any] | None) -> tuple[int, dict]:
        try:
            response = requests.request(
                "GET" if payload is None else "POST",
                f"{self.connection['flock_url']}/v1/{operation}",
                json=payload,
                headers={"Authorization": f"Bearer {self.connection[SECRET]}"},
                timeout=TIMEOUT,
                allow_redirects=False,
            )
        except requests.RequestException:
            raise FlockUnavailableError(_("The meeting media service is unavailable. Try again shortly."))
        try:
            body = response.json()
        except ValueError:
            body = {}
        return response.status_code, body if isinstance(body, dict) else {}


def get_client() -> FlockClient:
    """Raises ``FlockUnavailableError`` while the site has no connection and cannot get one."""

    is_suite_cloud_configured(raise_exception=True)
    return FlockClient(_get_stored() or _get_missing())


def fetch() -> Connection | None:
    """The connection as Suite Cloud gives it, or ``None`` when the tenant has no Meet. Saves nothing
    and raises Suite Cloud's errors."""

    answer, source = mail.ask_suite_cloud("tenant.get_meet_settings")
    if answer is None:
        return None
    values = answer if isinstance(answer, dict) else {}
    url, project, secret = (values.get(key) for key in ("flock_url", "flock_project", SECRET))
    if not (url and project and secret):
        frappe.throw(_("Suite Cloud gave incomplete Meet settings."), FlockUnavailableError)
    return {
        "flock_url": url.strip().rstrip("/"),
        "flock_project": project,
        "flock_secret": secret,
        "flock_connection_source": source,
    }


def refresh() -> Connection | None:
    """Asks Suite Cloud for the connection and saves it. Without Meet, the saved connection goes.
    Raises Suite Cloud's errors and then leaves what is saved."""

    connection = fetch()
    _save(connection)
    frappe.cache.delete_value(RETRY_KEY)
    if connection:
        _register_webhook(connection)
    return connection


def on_credentials_validated() -> str:
    """``suite_cloud_credentials_validated`` hook: reads the connection again. A failure must not
    fail the check, so it is logged, and the site asks again when it next needs the connection."""

    messages = list(frappe.local.message_log)
    try:
        with muted_messages():
            connection = refresh()
    except Exception:
        frappe.local.message_log = messages
        _log("The Meet connection could not be refreshed")
        return _("Meet could not read its connection now.")
    if connection:
        return _("Meet uses {0}.").format(frappe.bold(connection["flock_url"]))
    return _("This tenant has no Meet calls yet.")


def refresh_job() -> None:
    if not is_suite_cloud_configured():
        return
    try:
        refresh()
    except Exception:
        frappe.db.rollback()
        _log("The Meet connection could not be refreshed")


def keep_connection(settings) -> None:
    """Runs before Meet Settings is saved: the connection stays as Suite Cloud gave it."""

    fields = (*CONNECTION_FIELDS, WEBHOOK_SECRET)
    saved = frappe.db.get_value(SETTINGS, None, fields, as_dict=True) or {}
    settings.update({field: saved.get(field) for field in fields})


def _get_stored() -> Connection | None:
    settings = frappe.get_cached_doc(SETTINGS)
    if not has_suite_cloud_config():
        return None
    source = _get_source(*get_suite_cloud_config(("suite_cloud_url", "suite_cloud_tenant")))
    if not settings.get("flock_project") or settings.get("flock_connection_source") != source:
        return None
    secret = read_stored_secret(settings, SECRET)
    if not secret:
        return None
    return {
        "flock_url": settings.flock_url,
        "flock_project": settings.flock_project,
        "flock_secret": secret,
        "flock_connection_source": source,
    }


def _get_missing() -> Connection:
    connection = _ask()
    if connection is None:
        frappe.throw(
            _("This site is not connected to its meeting media service. Try again shortly."),
            FlockUnavailableError,
        )
    _enqueue_refresh()
    return connection


def _get_renewed(refused: Connection) -> Connection | None:
    """``None`` when Suite Cloud still gives the refused one: then the secret is not the problem."""

    connection = _ask()
    if connection is None:
        return None
    if all(connection[field] == refused[field] for field in ("flock_url", "flock_project", SECRET)):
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
            connection = fetch()
    except Exception:
        _log("The Meet connection could not be read")
        connection = None
    if connection is None:
        _wait()
    return connection


def _wait() -> None:
    frappe.cache.set_value(RETRY_KEY, 1, expires_in_sec=RETRY_SECONDS)


def _enqueue_refresh() -> None:
    frappe.enqueue(
        "suite.meet.flock.refresh_job", queue="short", job_id="suite-flock-connection", deduplicate=True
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


def webhook_secret() -> str | None:
    return read_stored_secret(frappe.get_cached_doc(SETTINGS), WEBHOOK_SECRET)


def _register_webhook(connection: Connection) -> None:
    """Points the project's recording events at this site, signed with a key only the two share. A
    failure is logged; the next refresh registers it again."""

    secret = webhook_secret()
    if not secret:
        secret = secrets.token_urlsafe(48)
        set_encrypted_password(SETTINGS, SETTINGS, secret, WEBHOOK_SECRET)
        frappe.db.set_single_value(SETTINGS, WEBHOOK_SECRET, "*" * len(secret), update_modified=False)
        frappe.clear_document_cache(SETTINGS, SETTINGS)
    url = frappe.utils.get_url("/api/method/suite.meet.api.media.platform_event")
    try:
        FlockClient(connection).call("webhooks", {"url": url, "secret": secret})
    except (frappe.ValidationError, frappe.PermissionError):
        _log("The Meet recording webhook could not be registered")


def _get_source(url: str | None, tenant: str | None) -> str:
    return f"{tenant or ''} at {(url or '').strip().rstrip('/')}"


def _log(title: str) -> None:
    frappe.log_error(title=title, message=frappe.get_traceback())
