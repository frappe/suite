from suite.mail.install import PROVIDER_IMPORT_RATE_LIMITS
from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit


def execute() -> None:
    """Give an existing site the limits a new one gets from `install.add_rate_limits`."""

    for limit in PROVIDER_IMPORT_RATE_LIMITS:
        create_rate_limit(**limit)
