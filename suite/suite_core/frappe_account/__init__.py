"""A person's account on a Frappe site — the company's ERPNext or Frappe HR — connected to Suite.

Each person connects their own account by signing in there with OAuth, and Suite's apps read that
site as them. What they read is theirs alone; nothing is matched by address, and no key that reads
everyone's records is kept. Calendar shows their holidays and leave from it.
"""

from typing import TypedDict

import frappe

from suite.suite_core.frappe_account import oauth
from suite.suite_core.frappe_account.site import SiteNotFound, SiteRefused, call_site

__all__ = ["SiteNotFound", "SiteRefused", "Status", "available", "connection", "get", "status"]


class Status(TypedDict):
    available: bool
    site_url: str | None
    site_user: str | None


def available() -> bool:
    """Whether people here may connect: the settings are on, with a site to connect to."""

    doc = frappe.get_cached_doc(oauth.SETTINGS)
    return bool(doc.enabled and doc.site_url)


def status(user: str) -> Status:
    """Whether `user` may connect, where to, and who they signed in there as."""

    if not available():
        return {"available": False, "site_url": None, "site_user": None}
    return {
        "available": True,
        "site_url": frappe.get_cached_doc(oauth.SETTINGS).site_url,
        "site_user": frappe.db.get_value(oauth.ACCOUNT, user, "site_user"),
    }


def connection(user: str) -> str | None:
    """Names `user`'s connection while they have one. It changes each time they sign in again, so
    what an app keeps from reading the site as them can be keyed by it and outlives no connection."""

    if not available():
        return None
    row = frappe.db.get_value(oauth.ACCOUNT, user, ["site_user", "connected_on"], as_dict=True)
    return f"{row.site_user}|{row.connected_on}" if row else None


def get(user: str, path: str, params: dict | None = None):
    """The Frappe site's answer to a GET for `path`, asked as `user`.

    An access token the site no longer takes is refreshed once and the request asked again: the
    site may have revoked it before it was due to run out.
    """

    site_url = oauth.settings().site_url
    try:
        return _get(site_url, path, params, oauth.access_token(user))
    except SiteRefused:
        return _get(site_url, path, params, oauth.access_token(user, force_refresh=True))


def _get(site_url: str, path: str, params: dict | None, token: str):
    return call_site(site_url, "GET", path, params=params, headers={"Authorization": f"Bearer {token}"})
