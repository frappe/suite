"""Signing in to the server an import reads with OAuth, in place of a password.

A person signs in at their provider in a browser window and consents; the provider sends the
browser back to this site with a code, which Suite swaps for a refresh token. The import keeps
that, encrypted, where a password import keeps the password, and swaps it for a short-lived
access token before each step: Vandelay signs in with the token it is started with and never
renews it.

The OAuth client is the site's own for a provider Suite names: its addresses and scopes are
recorded here, and an administrator enters its ID and secret once in Mail Settings. For a server
of one's own the person enters the client, and the import keeps it.

A sign-in is bound to whoever started it: its state is a random value kept server side with the
user, a PKCE verifier and the import to start, used once, and refused for anybody else.

Suite reaches a token address only through ``egress``, so one a person enters, or a name that
comes to point inside Suite's network, is never connected to.
"""

import base64
import hashlib
import re
import secrets
from collections.abc import Mapping
from dataclasses import dataclass, field
from urllib.parse import urlencode

import frappe
import jwt
import requests
from frappe import _
from frappe.utils import get_url, validate_email_address
from frappe.utils.password import decrypt, encrypt

from suite.mail.account_import import egress
from suite.mail.account_import.sources import Provider, SourceKind, get_public_url

CALLBACK = "/api/method/suite.mail.http.account_imports.finish_account_import_sign_in"
CLIENT_DOCTYPE = "Account Import OAuth Client"
STATE_SECONDS = 10 * 60
TOKEN_TIMEOUT = 15
DEFAULT_LIFETIME = 60 * 60
TOO_MANY_REQUESTS = 429
SERVER_ERROR = 500
MAX_CLIENT_ID_LENGTH = 255
MAX_SCOPE_LENGTH = 1000
SCOPE_PATTERN = re.compile(r"^[!#-\[\]-~]+( [!#-\[\]-~]+)*$")
IDENTITY_SCOPES = "openid email"
GOOGLE_SCOPES: dict[SourceKind, str] = {
    "IMAP": "https://mail.google.com/",
    "CalDAV": "https://www.googleapis.com/auth/calendar",
    "CardDAV": "https://www.googleapis.com/auth/carddav",
}


class Refused(Exception):
    """The provider turned the sign-in down: the consent was withdrawn, the client is not the
    one it knows, or it handed back nothing to sign in with. Asking again changes nothing."""


class Unreachable(Exception):
    """The provider's token address could not be reached, or failed: it may answer next time."""


@dataclass(frozen=True)
class Issuer:
    """Where a provider Suite names signs people in, and the scope each kind of source needs.
    ``parameters`` go with the person to the sign-in page."""

    authorization_url: str
    token_url: str
    scopes: dict[SourceKind, str]
    parameters: dict[str, str] = field(default_factory=dict)


ISSUERS: dict[Provider, Issuer] = {
    "Gmail": Issuer(
        "https://accounts.google.com/o/oauth2/v2/auth",
        "https://oauth2.googleapis.com/token",
        {kind: f"{scope} {IDENTITY_SCOPES}" for kind, scope in GOOGLE_SCOPES.items()},
        {"access_type": "offline", "prompt": "select_account consent"},
    ),
    "Outlook": Issuer(
        "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        "https://login.microsoftonline.com/common/oauth2/v2.0/token",
        {"IMAP": f"https://outlook.office.com/IMAP.AccessAsUser.All offline_access {IDENTITY_SCOPES}"},
        {"prompt": "select_account"},
    ),
    "Yahoo": Issuer(
        "https://api.login.yahoo.com/oauth2/request_auth",
        "https://api.login.yahoo.com/oauth2/get_token",
        {"IMAP": f"mail-r {IDENTITY_SCOPES}"},
    ),
}


@dataclass(frozen=True)
class Client:
    """The OAuth client an import signs in through: the site's own, or one the person entered."""

    authorization_url: str
    token_url: str
    client_id: str
    client_secret: str
    scope: str
    parameters: Mapping[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Token:
    """What a provider handed back. ``refresh_token`` is empty when it keeps the one it was
    given, and ``address`` when it did not say who signed in."""

    access_token: str
    refresh_token: str
    lifetime: int
    address: str


def get_redirect_uri() -> str:
    """Where a provider sends people back: this site's own address from its config, never the one
    a request came in on, so an OAuth client is registered with one address."""

    return get_url(allow_header_override=False).rstrip("/") + CALLBACK


def get_site_providers() -> set[Provider]:
    """The providers this site holds an OAuth client of."""

    return {row.provider for row in frappe.get_cached_doc("Mail Settings").account_import_oauth_clients}


def get_client(row: Mapping, client_secret: str = "", *, is_kept: bool = False) -> Client:
    """The client an import signs in through, from what ``row`` says of the import: the site's
    for a provider Suite names, else the one the person entered, whose ``client_secret`` is
    given apart, as it is kept encrypted.

    Refuses with ``frappe.ValidationError`` a provider this site has no client of, and a client
    of the person's with a malformed address, ID or scope. A client ``is_kept`` when its import
    was checked as it was made: its addresses are not looked up again, so a name that does not
    resolve for a moment refuses nothing, and ``post`` still reaches only a public address.
    """

    if row.get("provider") != "Other":
        return get_site_client(row.get("source"), row.get("provider"))
    if is_kept:
        return Client(
            row.get("authorization_url") or "",
            row.get("token_url") or "",
            row.get("client_id") or "",
            client_secret,
            row.get("scope") or "",
        )
    client_id = (row.get("client_id") or "").strip()
    scope = " ".join((row.get("scope") or "").split())
    if not client_id or len(client_id) > MAX_CLIENT_ID_LENGTH:
        frappe.throw(_("Enter the client ID your provider gave you."))
    if len(scope) > MAX_SCOPE_LENGTH or (scope and not SCOPE_PATTERN.match(scope)):
        frappe.throw(_("Enter the scopes with a space between them."))
    return Client(
        get_public_url(
            row.get("authorization_url"), _("Enter the authorization URL, starting with https://.")
        ),
        get_public_url(row.get("token_url"), _("Enter the token URL, starting with https://.")),
        client_id,
        client_secret,
        scope,
    )


def get_site_client(kind: SourceKind, provider: Provider) -> Client:
    issuer = ISSUERS.get(provider)
    scope = issuer.scopes.get(kind) if issuer else None
    rows = frappe.get_cached_doc("Mail Settings").account_import_oauth_clients
    held = next((row for row in rows if row.provider == provider), None)
    if not (issuer and scope and held):
        frappe.throw(_("Signing in with {0} is not set up on this site.").format(provider))
    secret = held.get_password("client_secret", raise_exception=False) or ""
    return Client(
        issuer.authorization_url, issuer.token_url, held.client_id, secret, scope, issuer.parameters
    )


def begin(user: str, client: Client, pending: Mapping) -> str:
    """Where to send ``user`` to sign in and consent. ``pending`` says the import to start once
    they come back: it is kept for ten minutes, with any client secret in it encrypted."""

    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    kept = {**pending, "client_secret": encrypt(pending.get("client_secret") or "")}
    frappe.cache.set_value(
        get_state_key(state),
        {"user": user, "verifier": verifier, "pending": kept},
        expires_in_sec=STATE_SECONDS,
    )
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    query = {
        **client.parameters,
        "client_id": client.client_id,
        "response_type": "code",
        "redirect_uri": get_redirect_uri(),
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    if client.scope:
        query["scope"] = client.scope
    if pending.get("email_address"):
        query["login_hint"] = pending["email_address"]
    return f"{client.authorization_url}?{urlencode(query)}"


def take(user: str, state: str | None) -> dict:
    """The sign-in ``state`` was started for, by ``user`` alone and once: it is forgotten as it
    is read. Refuses with ``frappe.ValidationError`` any other."""

    key = get_state_key(state or "")
    flow = frappe.cache.get_value(key) if state else None
    if flow and not frappe.cache.delete(frappe.cache.make_key(key)):
        flow = None
    if not flow or flow["user"] != user:
        frappe.throw(_("This sign-in was not started here, or took too long. Start it again."))
    return flow


def redeem(flow: dict, code: str) -> tuple[dict, Token]:
    """Swaps the ``code`` a provider sent back for a sign-in that lasts, and answers the import
    ``flow`` was started for with it.

    Raises ``Refused`` when the provider turns the code down, hands back no refresh token, or,
    being one Suite names, does not say who signed in.
    """

    pending = {**flow["pending"], "client_secret": decrypt(flow["pending"]["client_secret"])}
    client = get_client(pending, pending["client_secret"])
    token = request_token(
        client,
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": get_redirect_uri(),
            "code_verifier": flow["verifier"],
        },
    )
    if not token.refresh_token:
        raise Refused("the provider handed back no refresh token")
    if pending.get("provider") != "Other":
        if not token.address:
            raise Refused("the provider did not say who signed in")
        pending["email_address"] = token.address
    return pending, token


def refresh(client: Client, refresh_token: str) -> Token:
    """A new access token for a sign-in an import keeps.

    Raises ``Refused`` when the provider no longer takes the sign-in, and ``Unreachable`` when it
    could not be asked.
    """

    return request_token(client, {"grant_type": "refresh_token", "refresh_token": refresh_token})


def request_token(client: Client, grant: dict[str, str]) -> Token:
    body = {**grant, "client_id": client.client_id}
    if client.client_secret:
        body["client_secret"] = client.client_secret
    try:
        response = post(client.token_url, body)
    except requests.RequestException as error:
        raise Unreachable(f"the token address was not reached: {type(error).__name__}") from error
    if response.status_code >= SERVER_ERROR or response.status_code == TOO_MANY_REQUESTS:
        raise Unreachable(f"the token address answered {response.status_code}")
    try:
        answer = response.json()
    except ValueError:
        answer = None
    if not isinstance(answer, dict) or not response.ok or not answer.get("access_token"):
        raise Refused(describe_refusal(response.status_code, answer))
    return Token(
        access_token=answer["access_token"],
        refresh_token=answer.get("refresh_token") or "",
        lifetime=get_lifetime(answer.get("expires_in")),
        address=get_address(answer.get("id_token")),
    )


def post(url: str, body: dict[str, str]) -> requests.Response:
    """Posts ``body`` to a token address through ``egress``, following no redirect: the address
    is reached only where it is on the public internet.

    ``requests`` sends a proxy its credential only when the proxy's address carries a password
    too, so the address is given an empty one.
    """

    with egress.serve({}) as environment, requests.Session() as session:
        session.trust_env = False
        proxy = environment["HTTPS_PROXY"].replace("@", ":@", 1)
        return session.post(
            url,
            data=body,
            headers={"Accept": "application/json"},
            proxies={"https": proxy, "http": proxy},
            allow_redirects=False,
            timeout=TOKEN_TIMEOUT,
        )


def describe_refusal(status: int, answer: object) -> str:
    """What a provider said as it refused, for the import's log: its error code and description,
    never a token."""

    if not isinstance(answer, dict) or not answer.get("error"):
        return f"the token address answered {status}"
    said = " ".join(str(answer[key]) for key in ("error", "error_description") if answer.get(key))
    return f"the provider refused the sign-in: {said}"


def get_lifetime(expires_in: object) -> int:
    try:
        return int(str(expires_in)) or DEFAULT_LIFETIME
    except ValueError:
        return DEFAULT_LIFETIME


def get_address(id_token: object) -> str:
    """The address an ID token says signed in, or nothing. The token came straight from the
    provider's token address over TLS, so its signature is not checked again."""

    if not isinstance(id_token, str):
        return ""
    try:
        claims = jwt.decode(id_token, options={"verify_signature": False})
    except jwt.PyJWTError:
        return ""
    named = claims.get("email") or claims.get("preferred_username")
    return (validate_email_address(named) or "") if isinstance(named, str) else ""


def get_state_key(state: str) -> str:
    return f"account_import_sign_in:{state}"
