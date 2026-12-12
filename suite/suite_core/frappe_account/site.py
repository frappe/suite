"""Requests to the Frappe site people connect their accounts on.

Every request goes through `call_site`, which reads an answer as one from somebody else's server:
no redirect is followed, because one could send this server to an address on the inside network,
and an answer is read uncompressed and only up to 25 MB, because 25 MB compressed can unpack to
gigabytes.
"""

import json
from urllib.parse import urlparse

import frappe
import requests
from frappe import _

from suite.utils import convert_html_to_text

TIMEOUT = (10, 30)

MAX_RESPONSE_BYTES = 25 * 1024 * 1024

REGISTER = "/api/method/frappe.integrations.oauth2.register_client"


class SiteRefused(frappe.ValidationError):
    """The Frappe site refused the sign-in this site holds for someone."""


class SiteNotFound(frappe.ValidationError):
    """The Frappe site has no such method or record, such as an HR method on a site without HR."""


class SiteSaidNo(frappe.ValidationError):
    """The Frappe site would not do what was asked, and said why: a rule of its own, such as a leave
    balance too small, or a permission the person lacks there. Carries the site's own words."""


class SiteRejected(frappe.ValidationError):
    """The Frappe site called the request a bad one (400), as its OAuth server answers a grant it
    will not take: a refresh token it revoked, or a code already used."""


def call_site(
    site_url: str,
    method: str,
    path: str,
    params: dict | None = None,
    data: dict | None = None,
    headers: dict | None = None,
    json_body: dict | None = None,
):
    """The Frappe site's JSON answer to one request, read as one from somebody else's server."""

    send = requests.get if method == "GET" else requests.post
    try:
        response = send(
            f"{site_url}{path}",
            params=params,
            data=data,
            json=json_body,
            headers={**(headers or {}), "Accept-Encoding": "identity"},
            timeout=TIMEOUT,
            allow_redirects=False,
            stream=True,
        )
        body = response.raw.read(MAX_RESPONSE_BYTES + 1, decode_content=False)
    except requests.RequestException as e:
        frappe.throw(_("The Frappe site could not be reached: {0}").format(type(e).__name__))

    if response.status_code == 401:
        raise SiteRefused(_("The Frappe site refused the sign-in. Connect your account again."))
    if response.status_code == 404 and path == REGISTER:
        frappe.throw(
            _(
                "The Frappe site does not let apps register themselves. Make an OAuth Client there for "
                "this site, and enter its ID and secret here."
            )
        )
    if response.status_code == 404:
        raise SiteNotFound(_("The Frappe site has nothing at {0}.").format(path))
    if response.status_code in (403, 417) and (said := _said(body)):
        frappe.throw(said, SiteSaidNo)
    if response.status_code == 400:
        frappe.throw(_("The Frappe site answered 400 for {0}.").format(path), SiteRejected)
    if response.status_code not in (200, 201):
        frappe.throw(_("The Frappe site answered {0} for {1}.").format(response.status_code, path))
    if len(body) > MAX_RESPONSE_BYTES:
        frappe.throw(_("The Frappe site's answer for {0} is too large.").format(path))

    try:
        return json.loads(body)
    except ValueError:
        frappe.throw(_("The Frappe site's answer for {0} is not a Frappe API answer.").format(path))


def _said(body: bytes) -> str:
    """The message a Frappe site put on a refusal, as plain text with no tag left in it, since a
    toast reads it as HTML, or nothing."""

    try:
        messages = json.loads(json.loads(body)["_server_messages"])
        said = [json.loads(message).get("message") or "" for message in messages]
    except (ValueError, KeyError, TypeError, AttributeError):
        return ""
    plain = convert_html_to_text(" ".join(said)).strip()[:500]
    return plain.replace("<", "&lt;").replace(">", "&gt;")


def validate_site_url(site_url: str | None) -> str:
    """The Frappe site as a plain https URL, or nothing.

    An administrator types it and this server fetches it, so anything but the site alone is
    refused: a URL with a path, a `file://` URL or one carrying its own credentials would have
    this server read what it can reach rather than what the site holds.
    """

    site_url = (site_url or "").strip().rstrip("/")
    if not site_url:
        return ""

    parsed = urlparse(site_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        frappe.throw(_("The Frappe site URL must start with https:// and name a host."))
    if parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        frappe.throw(_("The Frappe site URL is the site alone: no path, query or credentials."))
    if parsed.scheme == "http" and not _loopback(parsed.hostname):
        frappe.throw(_("The Frappe site must be reached over https."))

    return site_url


def _loopback(hostname: str) -> bool:
    return hostname in ("localhost", "127.0.0.1") or hostname.endswith(".localhost")
