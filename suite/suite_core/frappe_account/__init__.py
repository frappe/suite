"""A person's account on a Frappe site — the company's ERPNext or Frappe HR — connected to Suite.

Each person connects their own account by signing in there with OAuth, and Suite's apps read that
site as them. What they read is theirs alone; nothing is matched by address, and no key that reads
everyone's records is kept. Calendar shows their holidays and leave from it.
"""

from typing import TypedDict

import frappe

from suite.suite_core.frappe_account import oauth
from suite.suite_core.frappe_account.site import SiteNotFound, SiteRefused, SiteSaidNo, call_site

__all__ = [
    "SiteNotFound",
    "SiteRefused",
    "SiteSaidNo",
    "Status",
    "available",
    "connection",
    "get",
    "post",
    "status",
]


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

    return _as(user, "GET", path, params=params)


def post(user: str, path: str, body: dict):
    """The Frappe site's answer to a POST of `body` to `path`, sent as `user`.

    Sent again only when the site refused the access token, so it did nothing with the first.
    """

    return _as(user, "POST", path, json_body=body)


def _as(user: str, method: str, path: str, **request):
    site_url = oauth.settings().site_url
    token = oauth.access_token(user)
    try:
        return _call(site_url, method, path, token, request)
    except SiteRefused:
        return _call(site_url, method, path, oauth.access_token(user, refused=token), request)


def _call(site_url: str, method: str, path: str, token: str, request: dict):
    return call_site(site_url, method, path, headers={"Authorization": f"Bearer {token}"}, **request)
