import frappe

from suite.mail.install import TARGET_RATE_LIMITS
from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit

ONLINE = True


def execute() -> None:
    """Give an existing site the limits a new one gets from `install.add_rate_limits`."""

    for limit in TARGET_RATE_LIMITS:
        if not frappe.db.exists("Rate Limit", {"method_path": limit["method_path"], "key_": limit["key"]}):
            create_rate_limit(**limit)
