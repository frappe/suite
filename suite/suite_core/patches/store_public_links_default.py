from suite.suite_core.utils import store_public_links_default

ONLINE = True


def execute() -> None:
    """Existing sites keep their public links: Allow Public Links is stored as on unless already set."""
    store_public_links_default()


def expand() -> None:
    """The new release reads a missing value as off, so store it before the switch."""
    execute()
