from suite.suite_core.utils import store_public_links_default


def execute() -> None:
    """Existing sites keep their public links: Allow Public Links is stored as on unless already set."""
    store_public_links_default()
