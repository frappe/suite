import frappe

from suite.mail.install import ACCOUNT_IMPORT_RATE_LIMITS
from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit


def execute() -> None:
    """Give an existing site the sign-in limit a new one gets from `install.add_rate_limits`, and
    say of every import made before there was a choice that it signs in with a password."""

    for limit in ACCOUNT_IMPORT_RATE_LIMITS:
        create_rate_limit(**limit)
    frappe.db.set_value("Account Import", {"authentication": ["is", "not set"]}, "authentication", "Password")
