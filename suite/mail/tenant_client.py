"""The transport of the tenant APIs: Suite Cloud's and Mailroom's.

Both sign a request with a tenant id and secret, sent as ``Authorization: Tenant <id>:<secret>``, and
answer alike. Each service is a subclass with its own credentials and its own errors, so a caller
can tell whose outage or refusal it is. A refused sign-in never ran the call, so it can be sent again.
"""

import json
from typing import Any, ClassVar

import frappe
import requests
from frappe import _

from suite.mail.utils import log_mail_error
from suite.suite_core.suite_email import EmailDeliveryUnavailableError

DEFAULT_TIMEOUT = (30, 60)

VERB_BY_PREFIX = {
    "list_": "GET",
    "get_": "GET",
    "check_": "GET",
    "ping": "GET",
    "update_": "PATCH",
    "set_": "PUT",
    "delete_": "DELETE",
    "remove_": "DELETE",
}


class ServiceUnavailableError(EmailDeliveryUnavailableError):
    http_status_code = 503


class ServiceCredentialsError(frappe.PermissionError):
    """The service did not accept the site's tenant id and secret (a 403, not a 401: the admin's
    own session with this site is fine)."""


class ServiceSuspendedError(frappe.PermissionError):
    """The service suspended the site's tenant, so it refuses every call until it is resumed."""


class ServiceAddressError(frappe.PermissionError):
    """The secret is fine but this server's address is not on the tenant's allowed list."""


class MailNotConfiguredError(frappe.ValidationError):
    """The tenant has no mail yet."""


class MeetNotConfiguredError(frappe.ValidationError):
    """The tenant has no Flock project yet, so the site has no Meet calls."""


_REFUSALS: dict[str, type[Exception]] = {
    "DuplicateEntryError": frappe.DuplicateEntryError,
    "DoesNotExistError": frappe.DoesNotExistError,
    "TooManyRequestsError": frappe.TooManyRequestsError,
    "ValidationError": frappe.ValidationError,
    "InvalidInputError": frappe.ValidationError,
    "MailNotConfiguredError": MailNotConfiguredError,
    "MeetNotConfiguredError": MeetNotConfiguredError,
    "ClusterRejectedError": frappe.ValidationError,
    "TenantSuspendedError": ServiceSuspendedError,
    "HostedObjectError": frappe.PermissionError,
    "PermissionError": frappe.PermissionError,
}

_REFUSALS_BY_STATUS: dict[int, type[Exception]] = {
    404: frappe.DoesNotExistError,
    409: frappe.DuplicateEntryError,
    429: frappe.TooManyRequestsError,
}

_OUTAGES = (
    "ClusterMisconfiguredError",
    "ClusterFailedError",
    "ClusterUnavailableError",
    "StalwartUnavailableError",
)
_CREDENTIAL_REFUSALS = ("TenantAuthError", "AuthenticationError")


class TenantClient:
    service: ClassVar[str]
    set_in: ClassVar[str]
    api_prefix: ClassVar[str]
    unavailable: ClassVar[type[ServiceUnavailableError]]
    bad_credentials: ClassVar[type[ServiceCredentialsError]]
    bad_address: ClassVar[type[ServiceAddressError]]

    def __init__(
        self, base_url: str, tenant: str, secret: str, verify_ssl: bool = True, timeout=DEFAULT_TIMEOUT
    ) -> None:
        self.timeout = timeout
        self.session = requests.Session()
        self.session.verify = verify_ssl
        self.session.headers.update(
            {"Accept": "application/json", "Content-Type": "application/json"},
        )
        self.sign_in(base_url, tenant, secret)

    def sign_in(self, base_url: str, tenant: str, secret: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.tenant = tenant
        self.session.headers["Authorization"] = f"Tenant {tenant}:{secret}"

    def call(self, method: str, **params: Any) -> Any:
        """Calls ``<api>.<method>`` and returns its result.

        Refusals come back as the Frappe exception the service raised: not found (another tenant's
        object, or none), duplicate, too many requests, validation (limits, a Stalwart refusal) and
        permission. A suspended tenant, bad credentials, a refused address and an unavailable service
        are this client's own errors, with its own message. Anything else is logged and reported as
        unavailable.
        """

        response = self.send(method, {k: v for k, v in params.items() if v is not None})
        if response.ok:
            payload = response.json() if response.content else {}
            return payload.get("data") if isinstance(payload, dict) else payload

        self._raise_for(method, response)

    def send(self, method: str, params: dict[str, Any]) -> requests.Response:
        url = f"{self.base_url}{self.api_prefix}{method}"
        verb, payload = encoded(verb_for(method), params)
        try:
            return self.session.request(verb, url, timeout=self.timeout, allow_redirects=False, **payload)
        except requests.RequestException as e:
            log_mail_error(f"{self.service} unreachable ({method})", str(e))
            frappe.throw(_("The service is unreachable; try again shortly."), self.unavailable)

    def on_suspended(self) -> None:
        """The service answered that the tenant is suspended."""

    @property
    def suspended_message(self) -> str:
        """What a person is told in place of the service's own text, which names the tenant."""
        return _("This site is suspended. Contact your administrator.")

    def _raise_for(self, method: str, response: requests.Response) -> None:
        exc_type, message = _error_payload(response)
        if exc_type == "TenantSuspendedError":
            self.on_suspended()
            frappe.throw(self.suspended_message, ServiceSuspendedError)
        if exc_type == "TenantAddressError":
            log_mail_error(f"{self.service} refused this server's address ({method})", response.text[:2000])
            frappe.throw(
                _(
                    "{0} does not accept requests from this server's address; ask Frappe Cloud to update the site's allowed addresses."
                ).format(self.service),
                self.bad_address,
            )
        if is_credentials_refusal(response):
            log_mail_error(f"{self.service} rejected the site credentials ({method})", response.text[:2000])
            frappe.throw(
                _("{0} rejected this site's credentials; check {1}.").format(self.service, self.set_in),
                self.bad_credentials,
            )

        refusal = None
        if exc_type not in _OUTAGES:
            refusal = _REFUSALS.get(exc_type or "") or _REFUSALS_BY_STATUS.get(response.status_code)
            if refusal is None and 400 <= response.status_code < 500:
                refusal = frappe.ValidationError
        if refusal is not None:
            frappe.throw(message or _("The service refused the request."), refusal)

        log_mail_error(f"{self.service} error {response.status_code} ({method})", response.text[:4000])
        frappe.throw(_("The service is temporarily unavailable; try again shortly."), self.unavailable)


def is_credentials_refusal(response: requests.Response) -> bool:
    """Whether the service did not accept the tenant id and secret, so it did not run the call."""

    exc_type, _message = _error_payload(response)
    if exc_type in _CREDENTIAL_REFUSALS:
        return True
    known = exc_type in _REFUSALS or exc_type in _OUTAGES or exc_type == "TenantAddressError"
    return response.status_code in (401, 403) and not known


def verb_for(method: str) -> str:
    name = method.rsplit(".", 1)[-1]
    return next((verb for prefix, verb in VERB_BY_PREFIX.items() if name.startswith(prefix)), "POST")


def encoded(verb: str, params: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """The verb to send and the request's payload.

    A read carries its parameters in the query string. One with a list or object among them goes
    as a QUERY with a JSON body instead: 500 addresses for ``get_quotas`` do not fit the request
    line gunicorn or nginx accept. A write sends a JSON body.
    """

    if verb == "GET" and not any(isinstance(v, list | dict) for v in params.values()):
        query = {k: v if isinstance(v, str) else json.dumps(v, default=str) for k, v in params.items()}
        return "GET", {"params": query}
    return ("QUERY" if verb == "GET" else verb), {"data": json.dumps(params, default=str)}


def _error_payload(response: requests.Response) -> tuple[str | None, str | None]:
    """The type and message of the first error in Frappe's v2 error response."""

    try:
        payload = response.json()
    except ValueError:
        return None, None
    errors = payload.get("errors") if isinstance(payload, dict) else None
    if not isinstance(errors, list) or not errors or not isinstance(errors[0], dict):
        return None, None

    exc_type, message = errors[0].get("type"), errors[0].get("message")
    return (
        exc_type if isinstance(exc_type, str) else None,
        frappe.utils.strip_html(str(message)).strip() if message else None,
    )
