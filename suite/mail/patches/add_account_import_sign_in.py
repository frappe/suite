import frappe

from suite.mail.install import ACCOUNT_IMPORT_RATE_LIMITS
from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit


def execute() -> None:
    """Give an existing site the sign-in limit a new one gets from `install.add_rate_limits`, and
    say of every import made before there was a choice that it signs in with a password. When an
    import last changed is left as it was: retry and expiry go by it."""

    for limit in ACCOUNT_IMPORT_RATE_LIMITS:
        create_rate_limit(**limit)
    older = {"authentication": ["is", "not set"]}
    frappe.db.set_value("Account Import", older, "authentication", "Password", update_modified=False)
