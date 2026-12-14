from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import frappe
from frappe import _
from frappe.model.document import Document

SUITE_CLOUD_CONFIG_KEYS = ("suite_cloud_url", "suite_cloud_tenant", "suite_cloud_secret")


def get_suite_cloud_config(key: str | tuple[str, ...] | None = None) -> dict[str, Any] | tuple | Any:
    """Where this site's Suite Cloud is and how the site authenticates to it.

    The site config holds the three values, under the keys of the same names: whoever runs the
    site sets them there, as Frappe Cloud does when it registers the site.
    """

    keys = key or SUITE_CLOUD_CONFIG_KEYS
    if isinstance(keys, str):
        keys = (keys,)

    for field in keys:
        if field not in SUITE_CLOUD_CONFIG_KEYS:
            frappe.throw(_("Suite Cloud config key '{0}' not found").format(field))

    config = {field: frappe.conf.get(field) for field in keys}
    if not key:
        return config

    if len(keys) == 1:
        return config[keys[0]]

    return tuple(config[field] for field in keys)


def read_stored_secret(settings: Document, field: str) -> str | None:
    """None when the row is gone or the encryption key can't open it, with no message for the user."""

    try:
        with muted_messages():
            return settings.get_password(field, raise_exception=False)
    except ValueError:
        return None


@contextmanager
def muted_messages() -> Iterator[None]:
    """What fails inside leaves no message for the user whose request this is."""

    muted = frappe.flags.mute_messages
    frappe.flags.mute_messages = True
    try:
        yield
    finally:
        frappe.flags.mute_messages = muted


def uses_suite_cloud_fake() -> bool:
    """Whether a developer-mode site stands in a local fake for Suite Cloud (suite.mail.dev_suite_cloud)."""

    return bool(frappe.conf.get("suite_cloud_fake")) and bool(frappe.conf.get("developer_mode"))


def has_suite_cloud_config() -> bool:
    """Whether the site config holds any Suite Cloud value, complete or not.

    Suite Cloud then gives the site its mail connection; without one, an admin enters it.
    """

    return uses_suite_cloud_fake() or any(frappe.conf.get(field) for field in SUITE_CLOUD_CONFIG_KEYS)


def is_suite_cloud_configured(raise_exception: bool = False) -> bool:
    """Whether the site has a Suite Cloud: the site config holds every value."""

    if uses_suite_cloud_fake() or all(frappe.conf.get(field) for field in SUITE_CLOUD_CONFIG_KEYS):
        return True
    if raise_exception:
        frappe.throw(_("Suite Cloud is not configured. Please check the site config."))
    return False


def public_links_allowed() -> bool:
    """Whether people may share by link or publish to the web: Suite Settings' Allow Public Links.

    Off pauses every `$PUBLIC` and `$LINK:` grant without deleting it, so turning it back on restores
    them as they were. Reads through `get_single_value` so the value is cached only within this
    request or transaction (`frappe.db.value_cache`), never in the shared document cache where a
    concurrent reader could repopulate a stale On after disable commits. Without a database there is
    no setting to read, and links stay allowed.
    """

    if not frappe.db:
        return True
    return bool(frappe.db.get_single_value("Suite Settings", "allow_public_links"))


def store_public_links_default() -> None:
    """Store Allow Public Links as on where the site has no value for it yet.

    A Check with no stored value reads as off, and Frappe writes a single's defaults only when it is
    first saved, so a new or upgraded site would otherwise pause every public link it has.
    """

    stored = frappe.db.get_singles_dict("Suite Settings", cast=False)
    if stored.get("allow_public_links") is None:
        frappe.db.set_single_value("Suite Settings", "allow_public_links", 1, update_modified=False)
