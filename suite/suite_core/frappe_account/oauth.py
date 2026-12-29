"""Signing a person in to the Frappe site with OAuth, and keeping that sign-in.

Every person goes through one OAuth Client on the Frappe site for this site. The first connect
registers it there where the site lets apps register themselves (OAuth Settings, Enable Dynamic
Client Registration); otherwise an administrator makes it and enters its ID and secret.

Signing in is how a person proves which account on the Frappe site is theirs: that site's own
answer to who signed in, never a match on addresses, which often differ between the two sites.
One account there is one person here.

A flow is bound to whoever started it: its state is a random value kept server side with the user
and a PKCE verifier, used once, and refused for anybody else. The refresh token is kept, encrypted,
to read the site as that person while they use this one; the site replaces it on every refresh,
so one worker refreshes a person's sign-in at a time.
"""

import base64
import hashlib
import secrets
from datetime import timedelta
from urllib.parse import urlencode, urlsplit, urlunsplit

import frappe
from frappe import _
from frappe.utils import add_to_date, get_datetime, get_url, now_datetime

from suite.suite_core.frappe_account.site import REGISTER, SiteRefused, SiteRejected, call_site

SETTINGS = "Frappe Account Settings"
ACCOUNT = "Frappe Account"

AUTHORIZE = "/api/method/frappe.integrations.oauth2.authorize"
TOKEN = "/api/method/frappe.integrations.oauth2.get_token"
USERINFO = "/api/method/frappe.integrations.oauth2.openid_profile"
REVOKE = "/api/method/frappe.integrations.oauth2.revoke_token"

CALLBACK = "/api/method/suite.suite_core.frappe_account.oauth.callback"

SCOPE = "openid all"

STATE_SECONDS = 600

EARLY_REFRESH = timedelta(minutes=2)


def redirect_uri() -> str:
    """Where the Frappe site sends people back: this site's own address from its config, never the
    one a request came in on. A site reached at more than one address would otherwise be
    registered again for each, and every connection would go each time."""

    return site_address() + CALLBACK


def site_address() -> str:
    return get_url(allow_header_override=False).rstrip("/")


def settings():
    """The settings, when people may connect: on, with a site to connect to."""

    doc = frappe.get_cached_doc(SETTINGS)
    if not doc.enabled or not doc.site_url:
        frappe.throw(_("This site does not connect to a Frappe site."))
    return doc


def authorize_url(user: str, return_to: str | None = None) -> str:
    """Where to send `user` to sign in on the Frappe site. They come back to `return_to`, a page
    on this site, or to the home page."""

    _register_if_needed()
    site = settings()
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    frappe.cache.set_value(
        _state_key(state),
        {"user": user, "verifier": verifier, "return_to": _page_here(return_to)},
        expires_in_sec=STATE_SECONDS,
    )
    query = {
        "client_id": site.client_id,
        "response_type": "code",
        "redirect_uri": redirect_uri(),
        "scope": SCOPE,
        "state": state,
        "code_challenge": _challenge(verifier),
        "code_challenge_method": "S256",
    }
    return f"{site.site_url}{AUTHORIZE}?{urlencode(query)}"


@frappe.whitelist(methods=["GET"])
def callback(code: str | None = None, state: str | None = None, error: str | None = None) -> None:
    """Where the Frappe site sends the browser back. Finishes the flow its state was started for,
    by the user who started it, and sends the browser back to the page it started on."""

    flow = frappe.cache.get_value(_state_key(state or "")) if state else None
    if flow and not frappe.cache.delete(frappe.cache.make_key(_state_key(state))):
        flow = None
    if not flow or flow["user"] != frappe.session.user:
        frappe.throw(_("This sign-in was not started here, or took too long. Start it again."))

    if error or not code:
        _redirect(flow["return_to"], "cancelled")
        return

    token = _post_token(
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri(),
            "code_verifier": flow["verifier"],
        }
    )
    site_user = _site_user(token["access_token"])
    taken_by = frappe.db.get_value(
        ACCOUNT, {"site_user": site_user, "user": ("!=", frappe.session.user)}, "user"
    )
    if taken_by:
        _revoke(token["refresh_token"])
        frappe.throw(_("{0} is already connected to someone else here.").format(site_user))

    _keep(frappe.session.user, token, site_user=site_user)
    _redirect(flow["return_to"], "connected")


def access_token(user: str, refused: str | None = None) -> str:
    """A live access token for `user`: the one kept, or a new one when it is about to run out or
    the site refused `refused`, the token it was sent.

    The site replaces the refresh token on every refresh and refuses the one it replaced, so a
    refresh commits the transaction under way, whose snapshot can be older than another worker's
    refresh, and locks the sign-in until the new one is saved. A worker that waited for another's
    refresh reads the token it saved, and uses it. A refresh the site refuses is then a refusal of
    the latest refresh token: the sign-in is over there — revoked, or the person disabled — so the
    connection goes, and the person connects again.
    """

    if not refused:
        account = _account(user)
        if not _expiring(account):
            return account.get_password("access_token")

    frappe.db.commit()
    account = _locked_account(user)
    access = account.get_password("access_token")
    if access != refused and not _expiring(account):
        return access
    try:
        token = _post_token(
            {"grant_type": "refresh_token", "refresh_token": account.get_password("refresh_token")}
        )
    except SiteRefused:
        account.flags.signed_out_there = True
        account.delete(ignore_permissions=True)
        frappe.db.commit()
        raise
    _keep(user, token)
    return token["access_token"]


def disconnect(user: str) -> None:
    """Signs `user` out on the Frappe site and forgets the connection."""

    if frappe.db.exists(ACCOUNT, user):
        frappe.delete_doc(ACCOUNT, user, ignore_permissions=True)


def forget_all_connections() -> None:
    """Forgets every connection, without signing anyone out there: the site or OAuth Client they
    were made with is no longer the one in the settings, so its revocation endpoint is not ours."""

    for user in frappe.get_all(ACCOUNT, pluck="name"):
        account = frappe.get_doc(ACCOUNT, user)
        account.flags.signed_out_there = True
        account.delete(ignore_permissions=True)


def revoke_quietly(account) -> None:
    """Signs the account out on the Frappe site, where it is still signed in. A site that cannot
    be reached keeps the sign-in until it expires or an administrator there revokes it."""

    if account.flags.signed_out_there:
        return
    token = account.get_password("refresh_token", raise_exception=False)
    if not token:
        return
    try:
        _revoke(token)
    except frappe.ValidationError:
        frappe.clear_last_message()


def _register_if_needed() -> None:
    """Registers this site as an OAuth Client on the Frappe site, unless one is already entered.

    A client this site registered itself is registered again once this site's address has
    changed, since the Frappe site sends people back only to the address it was registered with.
    Every connection made through the old client goes with it; a client entered by hand is left
    to the administrator who made it.
    """

    site = settings()
    if site.client_id and site.registered_redirect_uri in (None, "", redirect_uri()):
        return
    replacing = bool(site.client_id)

    client = call_site(
        site.site_url,
        "POST",
        REGISTER,
        json_body={
            "client_name": _("Suite at {0}").format(site_address()),
            "redirect_uris": [redirect_uri()],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "client_secret_post",
            "scope": SCOPE,
        },
    )
    if not isinstance(client, dict) or not client.get("client_id") or not client.get("client_secret"):
        frappe.throw(_("The Frappe site did not register this site as an OAuth Client."))

    if replacing:
        forget_all_connections()
    doc = frappe.get_doc(SETTINGS)
    doc.flags.registering = True
    doc.client_id = client["client_id"]
    doc.client_secret = client["client_secret"]
    doc.registered_redirect_uri = redirect_uri()
    doc.save(ignore_permissions=True)
    frappe.db.commit()


def _post_token(body: dict) -> dict:
    """The site's token for `body`. Only a grant it turns down is a refusal: a site that cannot be
    reached, or fails, keeps the sign-in for the next try."""

    site = settings()
    try:
        token = call_site(
            site.site_url,
            "POST",
            TOKEN,
            data={
                **body,
                "client_id": site.client_id,
                "client_secret": site.get_password("client_secret", raise_exception=False) or "",
            },
        )
    except SiteRejected as e:
        raise SiteRefused(_("The Frappe site refused the sign-in. Connect your account again.")) from e
    if not isinstance(token, dict) or not token.get("access_token") or not token.get("refresh_token"):
        raise SiteRefused(_("The Frappe site did not hand back a sign-in. Connect your account again."))
    return token


def _site_user(access: str) -> str:
    profile = call_site(settings().site_url, "GET", USERINFO, headers={"Authorization": f"Bearer {access}"})
    email = profile.get("email") if isinstance(profile, dict) else None
    if not email:
        frappe.throw(_("The Frappe site did not say who signed in."))
    return email.strip().lower()


def _keep(user: str, token: dict, site_user: str | None = None) -> None:
    """Keeps the sign-in for `user`. Signing in again, as anyone there, starts a new connection
    (see `connection`); a refresh keeps the one there is."""

    if frappe.db.exists(ACCOUNT, user):
        account = frappe.get_doc(ACCOUNT, user)
    else:
        account = frappe.new_doc(ACCOUNT)
        account.user = user
    if site_user:
        account.site_user = site_user
        account.connected_on = now_datetime()
    account.access_token = token["access_token"]
    account.refresh_token = token["refresh_token"]
    account.token_expires_at = add_to_date(now_datetime(), seconds=int(token.get("expires_in") or 3600))
    account.save(ignore_permissions=True)
    frappe.db.commit()


def _revoke(token: str) -> None:
    site = settings()
    call_site(
        site.site_url,
        "POST",
        REVOKE,
        data={
            "token": token,
            "client_id": site.client_id,
            "client_secret": site.get_password("client_secret", raise_exception=False) or "",
        },
    )


def _account(user: str):
    if not frappe.db.exists(ACCOUNT, user):
        frappe.throw(_("Connect your ERPNext account first."))
    return frappe.get_doc(ACCOUNT, user)


def _locked_account(user: str):
    """`user`'s account as last committed, locked until this transaction ends. The lock is taken
    before anything is read, so the snapshot the rest is read from starts once it is held."""

    if not frappe.db.get_value(ACCOUNT, user, "name", for_update=True):
        frappe.throw(_("Connect your ERPNext account first."))
    return frappe.get_doc(ACCOUNT, user)


def _expiring(account) -> bool:
    expires = account.token_expires_at
    return not expires or get_datetime(expires) - EARLY_REFRESH <= now_datetime()


def _challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def _state_key(state: str) -> str:
    return f"frappe_account_oauth_state:{state}"


def _page_here(path: str | None) -> str:
    """`path` when it is a page on this site, else the home page: a sign-in never sends the browser
    on to another site."""

    parts = urlsplit(path or "")
    if parts.scheme or parts.netloc or not parts.path.startswith("/") or "\\" in parts.path:
        return "/"
    return urlunsplit(("", "", parts.path, parts.query, ""))


def _redirect(return_to: str, outcome: str) -> None:
    parts = urlsplit(return_to)
    told = urlencode({"frappe": outcome})
    query = f"{parts.query}&{told}" if parts.query else told
    frappe.local.response["type"] = "redirect"
    frappe.local.response["location"] = urlunsplit(("", "", parts.path, query, ""))
