# Copyright (c) 2026, Frappe and contributors
# For license information, please see license.txt

import frappe
from frappe.tests.utils import whitelist_for_tests

E2E_HOST_EMAIL = "meet-e2e-host@example.com"
E2E_HOST_PASSWORD = "MeetE2EHost!2026"


@whitelist_for_tests(methods=["POST"])
def provision_host() -> dict[str, str]:
    frappe.only_for("System Manager")

    if frappe.db.exists("User", E2E_HOST_EMAIL):
        user = frappe.get_doc("User", E2E_HOST_EMAIL)
        user.enabled = 1
        user.new_password = E2E_HOST_PASSWORD
        user.save(ignore_permissions=True)
    else:
        user = frappe.get_doc(
            {
                "doctype": "User",
                "email": E2E_HOST_EMAIL,
                "first_name": "Meet E2E Host",
                "enabled": 1,
                "send_welcome_email": 0,
                "new_password": E2E_HOST_PASSWORD,
            }
        )
        user.insert(ignore_permissions=True)

    user.add_roles("Suite User")
    return {"email": E2E_HOST_EMAIL, "password": E2E_HOST_PASSWORD}


@whitelist_for_tests()
def clear_rate_limits() -> None:
    """Clear Meet API rate-limit buckets shared by E2E browser contexts."""
    frappe.cache.delete_keys("rl:suite.meet.api.meeting.*")


def configure_flock_backend(flock_url: str, flock_project: str, flock_secret: str) -> None:
    """Store a local Flock connection for E2E runs on sites with allow_tests enabled."""
    if not frappe.conf.get("allow_tests"):
        frappe.throw("configure_flock_backend requires allow_tests", frappe.PermissionError)

    from suite.meet import flock
    from suite.suite_core.utils import get_suite_cloud_config

    source = flock._get_source(*get_suite_cloud_config(("suite_cloud_url", "suite_cloud_tenant")))
    flock._save(
        {
            "flock_url": flock_url.strip().rstrip("/"),
            "flock_project": flock_project,
            "flock_secret": flock_secret,
            "flock_connection_source": source,
        }
    )
    frappe.db.commit()


@whitelist_for_tests(methods=["POST"])
def set_media_backend(backend: str = "sfu") -> dict[str, str]:
    """Select whether non-E2EE Meet E2E rooms route to the legacy SFU or Flock."""
    frappe.only_for("System Manager")
    if backend not in ("sfu", "flock"):
        frappe.throw(f"Unsupported Meet E2E backend: {backend}", frappe.ValidationError)

    from suite.meet import flock, media_route

    if backend == "flock":
        if not isinstance(frappe.conf.get("meet_media_platform"), dict):
            frappe.throw("meet_media_platform is not configured on this site", frappe.ValidationError)
        flock.get_client()
        frappe.cache.set_value(media_route.E2E_ALL_ROOMS_CACHE_KEY, 1, expires_in_sec=3600)
    else:
        frappe.cache.delete_value(media_route.E2E_ALL_ROOMS_CACHE_KEY)

    return {"backend": backend}
