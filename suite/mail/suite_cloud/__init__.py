"""Client for Suite Cloud's tenant API: what Suite Cloud knows of the site as a customer.

That is its plan, title and contact, whether it is suspended, the emails sent for it, and the
settings that connect it to its mail (``suite.mail.mailroom``). The mail directory itself is
Mailroom's. Authentication is the site's tenant id and secret at Suite Cloud.
"""

from typing import Any

import frappe
from frappe import _
from frappe.utils import cint
from frappe.utils.caching import request_cache

from suite.mail.tenant_client import (
    ServiceAddressError,
    ServiceCredentialsError,
    ServiceUnavailableError,
    TenantClient,
)
from suite.mail.utils import get_config, log_mail_error
from suite.suite_core.utils import (
    SUITE_CLOUD_CONFIG_KEYS,
    get_suite_cloud_config,
    is_suite_cloud_configured,
    uses_suite_cloud_fake,
)

SUSPENDED_KEY = "suite:provider_suspended"


class SuiteCloudUnavailableError(ServiceUnavailableError):
    pass


class SuiteCloudCredentialsError(ServiceCredentialsError):
    pass


class SuiteCloudAddressError(ServiceAddressError):
    pass


class SuiteCloudClient(TenantClient):
    """Only Suite Cloud suspends the whole site. A successful ``tenant.ping`` ends the suspension."""

    service = "Suite Cloud"
    api_prefix = "/api/v2/method/suite_cloud.api."
    unavailable = SuiteCloudUnavailableError
    bad_credentials = SuiteCloudCredentialsError
    bad_address = SuiteCloudAddressError

    def call(self, method: str, **params: Any) -> Any:
        result = super().call(method, **params)
        if method == "tenant.ping":
            frappe.cache.delete_value(SUSPENDED_KEY)
        return result

    def on_suspended(self) -> None:
        frappe.cache.set_value(SUSPENDED_KEY, True)


@request_cache
def get_client() -> SuiteCloudClient:
    if uses_suite_cloud_fake():
        from suite.mail import dev_suite_cloud

        return dev_suite_cloud.DevSuiteCloud("suite_cloud")  # type: ignore[return-value]
    is_suite_cloud_configured(raise_exception=True)
    url, tenant, secret = get_suite_cloud_config(SUITE_CLOUD_CONFIG_KEYS)
    if not secret:
        log_mail_error("Suite Cloud secret can't be read")
        frappe.throw(_("This site can't read its Suite Cloud secret."), SuiteCloudUnavailableError)

    return build_client(url, tenant, secret)


def build_client(url: str, tenant: str, secret: str) -> SuiteCloudClient:
    """A client for credentials that may not be saved yet."""

    return SuiteCloudClient(url, tenant, secret, verify_ssl=bool(cint(get_config("verify_ssl"))))
