"""Where an account import reads from: the kinds of source, the providers Suite names, the server
of each, and the ways to sign in there."""

import ipaddress
import re
import socket
from collections.abc import Collection
from dataclasses import dataclass
from typing import Literal, TypedDict, get_args
from urllib.parse import urlsplit

import frappe
from frappe import _
from frappe.utils import validate_email_address

SourceKind = Literal["IMAP", "CalDAV", "CardDAV", "ManageSieve", "Maildir", "Takeout"]
Provider = Literal["Gmail", "Outlook", "iCloud", "Yahoo", "Other"]
Authentication = Literal["Password", "OAuth", "Access Token", "Service Account"]
SOURCES: tuple[SourceKind, ...] = get_args(SourceKind)
PROVIDERS: tuple[Provider, ...] = get_args(Provider)
FILE_SOURCES: tuple[SourceKind, ...] = ("Maildir", "Takeout")
DAV_SOURCES: tuple[SourceKind, ...] = ("CalDAV", "CardDAV")
TOKEN_AUTHENTICATIONS: tuple[Authentication, ...] = ("OAuth", "Access Token")
OWN_SERVER_AUTHENTICATIONS: tuple[Authentication, ...] = ("Password", "OAuth", "Access Token")
DESK_AUTHENTICATIONS: tuple[Authentication, ...] = ("Service Account",)


@dataclass(frozen=True)
class Preset:
    """A server Suite names, and the ways it takes a sign-in, the one to offer first leading."""

    server: str
    authentications: tuple[Authentication, ...] = ("Password",)


PRESETS: dict[SourceKind, dict[Provider, Preset]] = {
    "IMAP": {
        "Gmail": Preset("imap.gmail.com", ("OAuth", "Password", "Service Account")),
        "Outlook": Preset("outlook.office365.com", ("OAuth",)),
        "iCloud": Preset("imap.mail.me.com"),
        "Yahoo": Preset("imap.mail.yahoo.com", ("OAuth", "Password")),
    },
    "CalDAV": {
        "Gmail": Preset("https://apidata.googleusercontent.com/caldav/v2/", ("OAuth",)),
        "iCloud": Preset("https://caldav.icloud.com"),
        "Yahoo": Preset("https://caldav.calendar.yahoo.com"),
    },
    "CardDAV": {
        "Gmail": Preset("https://www.googleapis.com/.well-known/carddav", ("OAuth",)),
        "iCloud": Preset("https://contacts.icloud.com"),
        "Yahoo": Preset("https://carddav.address.yahoo.com"),
    },
}
DEFAULT_PORTS: dict[SourceKind, int] = {"IMAP": 993, "ManageSieve": 4190}
SCHEMES: dict[SourceKind, str] = {"IMAP": "imaps", "ManageSieve": "sieve"}
OBJECTS: dict[SourceKind, str] = {
    "IMAP": "mailbox,email",
    "CalDAV": "calendar,calendarevent",
    "CardDAV": "addressbook,contactcard",
    "ManageSieve": "sievescript",
    "Maildir": "mailbox,email",
    "Takeout": "mailbox,email,calendar,calendarevent,addressbook,contactcard",
}
HTTPS_PORT = 443
MAX_PORT = 65535
HOST_PATTERN = re.compile(
    r"^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$"
)
LOGIN_PATTERN = re.compile(r"^[^\s\x00-\x1f\x7f]+$")
URL_PATTERN = re.compile(r"^https://[!-~]+$")
MAX_LOGIN_LENGTH = 254
MAX_URL_LENGTH = 1000
NAT64 = (ipaddress.ip_network("64:ff9b::/96"), ipaddress.ip_network("64:ff9b:1::/48"))


class LookupFailedError(Exception):
    """A server's name did not resolve."""


class PrivateAddressError(Exception):
    """A server's name resolves to an address off the public internet."""


class ProviderOption(TypedDict):
    """A provider Suite knows the server of, and the ways a person can sign in there now."""

    provider: Provider
    authentications: list[Authentication]


class SourceOption(TypedDict):
    """One kind of source as a person chooses it: the providers Suite knows the server of, the
    ways to sign in to a server of one's own, the port it takes unless told otherwise, and
    whether it is an upload."""

    source: SourceKind
    providers: list[ProviderOption]
    authentications: list[Authentication]
    default_port: int | None
    is_upload: bool


@dataclass(frozen=True)
class Source:
    """What one import reads: a server and the sign-in used there, or a folder of files.

    A mail or filter server is named by ``host`` and ``port``, a calendar or contacts server by
    ``url``, and an uploaded archive by ``path``, where it was extracted. ``act_as`` is the
    mailbox a password of someone else's, such as a master user's, is to read. ``key_file`` is
    where a service account's key is kept while a step runs.
    """

    kind: SourceKind
    login: str = ""
    host: str = ""
    port: int = 0
    url: str = ""
    path: str = ""
    authentication: Authentication = "Password"
    act_as: str = ""
    key_file: str = ""

    @property
    def is_file(self) -> bool:
        return self.kind in FILE_SOURCES

    @property
    def is_counted(self) -> bool:
        """Whether Vandelay can count what a read would bring, and say how far a read is."""

        return self.kind == "IMAP"

    @property
    def is_over_http(self) -> bool:
        return self.kind in DAV_SOURCES

    @property
    def address(self) -> str:
        """The server as Vandelay is told it: always one that speaks TLS."""

        if self.kind in SCHEMES:
            return f"{SCHEMES[self.kind]}://{self.host}:{self.port}"
        return self.url

    @property
    def arguments(self) -> list[str]:
        """What tells Vandelay to read this source."""

        command = ["import", self.kind.lower()]
        if self.is_file:
            return [*command, self.path]
        return [*command, f"--url={self.address}", *self.sign_in_arguments]

    @property
    def sign_in_arguments(self) -> list[str]:
        """What tells Vandelay how to sign in. A secret is never among them: a password or token
        travels in the environment, and a service account's key in a file only Suite reads.

        A mail or filter server is told who a token signs in; a calendar or contacts server
        reads that from the token alone.
        """

        if self.authentication == "Service Account":
            return [f"--auth-service-account={self.key_file}", f"--auth-user={self.login}"]
        if self.authentication in TOKEN_AUTHENTICATIONS:
            return ["--auth-bearer", *([f"--auth-user={self.login}"] if self.kind in SCHEMES else [])]
        if self.act_as:
            return [f"--auth-basic={self.login}", f"--auth-as={self.act_as}"]
        return [f"--auth-basic={self.login}"]

    @property
    def secret_variable(self) -> str:
        """The environment variable Vandelay reads this source's password or token from."""

        return "VANDELAY_TOKEN" if self.authentication in TOKEN_AUTHENTICATIONS else "VANDELAY_PASSWORD"

    @property
    def objects(self) -> str:
        """The types of item this source brings, as Vandelay names them when it writes."""

        return OBJECTS[self.kind]


def get_options(oauth_providers: Collection[Provider]) -> list[SourceOption]:
    """What a person can import from. A named provider offers OAuth only when it is among
    ``oauth_providers``, those this site holds an OAuth client of, and is left out when that
    leaves it no way to sign in. A way to sign in that only the desk takes is never offered."""

    options = []
    for kind in SOURCES:
        providers = [
            ProviderOption(
                provider=provider,
                authentications=[
                    authentication
                    for authentication in preset.authentications
                    if authentication not in DESK_AUTHENTICATIONS
                    and (authentication != "OAuth" or provider in oauth_providers)
                ],
            )
            for provider, preset in PRESETS.get(kind, {}).items()
        ]
        options.append(
            SourceOption(
                source=kind,
                providers=[option for option in providers if option["authentications"]],
                authentications=[] if kind in FILE_SOURCES else list(OWN_SERVER_AUTHENTICATIONS),
                default_port=DEFAULT_PORTS.get(kind),
                is_upload=kind in FILE_SOURCES,
            )
        )
    return options


def get_source(
    kind: SourceKind,
    provider: Provider,
    login: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
    authentication: Authentication = "Password",
    act_as: str | None = None,
) -> Source:
    """The server ``provider`` names for ``kind``, the given one for ``Other``, or an upload.

    Refuses a kind or provider Suite does not name, a way to sign in the server does not take,
    a malformed sign-in name, server name or address, and a server that is not on the public
    internet: the import connects from Suite's own network, so a private address would let a
    person reach what only Suite may.
    """

    if kind not in SOURCES:
        frappe.throw(_("Choose what to import."))
    if kind in FILE_SOURCES:
        return Source(kind)
    if provider not in PROVIDERS:
        frappe.throw(_("Choose where to import from."))
    login = get_login(provider, login)
    sign_in = get_sign_in(kind, provider, authentication, act_as)
    if provider != "Other":
        return get_preset(kind, provider, login, sign_in)
    if kind in DAV_SOURCES:
        return Source(kind, login, url=get_public_url(url), **sign_in)
    host, port = get_public_host(kind, host, port)
    return Source(kind, login, host, port, **sign_in)


def get_sign_in(
    kind: SourceKind, provider: Provider, authentication: Authentication, act_as: str | None
) -> dict[str, str]:
    """How the import signs in, as ``Source`` takes it. A password can read a mailbox that is
    not its own only at a mail or filter server of one's own, where a master user may."""

    preset = PRESETS.get(kind, {}).get(provider)
    offered = preset.authentications if preset else OWN_SERVER_AUTHENTICATIONS
    if (preset or provider == "Other") and authentication not in offered:
        frappe.throw(_("Choose how to sign in."))
    act_as = (act_as or "").strip()
    if not act_as:
        return {"authentication": authentication}
    if provider != "Other" or kind not in SCHEMES or authentication != "Password":
        frappe.throw(_("Only a password at a mail or filter server of your own can act as someone else."))
    if len(act_as) > MAX_LOGIN_LENGTH or not LOGIN_PATTERN.match(act_as):
        frappe.throw(_("Enter the email address or user name of the mailbox to import."))
    return {"authentication": authentication, "act_as": act_as}


def get_login(provider: Provider, login: str | None) -> str:
    """The name to sign in with: an email address, or any user name at a server of one's own, of
    at most ``MAX_LOGIN_LENGTH`` characters, the longest an email address can be."""

    login = (login or "").strip()
    if len(login) > MAX_LOGIN_LENGTH:
        frappe.throw(_("Enter a sign-in name of {0} characters or fewer.").format(MAX_LOGIN_LENGTH))
    if provider == "Other" and LOGIN_PATTERN.match(login):
        return login
    address = validate_email_address(login)
    if not address:
        frappe.throw(_("Enter the email address or user name you sign in with there."))
    return address


def get_preset(kind: SourceKind, provider: Provider, login: str, sign_in: dict[str, str]) -> Source:
    preset = PRESETS.get(kind, {}).get(provider)
    if not preset:
        frappe.throw(_("Suite can't import this from {0}.").format(provider))
    if kind in DAV_SOURCES:
        return Source(kind, login, url=preset.server, **sign_in)
    return Source(kind, login, preset.server, DEFAULT_PORTS[kind], **sign_in)


def get_public_host(kind: SourceKind, host: str | None, port: int | None) -> tuple[str, int]:
    host = (host or "").strip().lower()
    port = int(port or DEFAULT_PORTS[kind])
    if not HOST_PATTERN.match(host):
        frappe.throw(_("Enter the name of the server, such as mail.example.com."))
    if not 0 < port <= MAX_PORT:
        frappe.throw(_("Enter a port from 1 to {0}.").format(MAX_PORT))
    if not is_public_host(host, port):
        frappe.throw(_("{0} is not a server Suite can reach.").format(host))
    return host, port


def get_public_url(url: str | None, malformed: str | None = None) -> str:
    """An ``https`` address with no sign-in inside it, on a server on the public internet.
    ``malformed`` is what a person is told of an address that is not one."""

    url = (url or "").strip()
    if len(url) > MAX_URL_LENGTH:
        frappe.throw(_("Enter a server address of {0} characters or fewer.").format(MAX_URL_LENGTH))
    try:
        parts = urlsplit(url)
        host, port = (parts.hostname or "").lower(), parts.port or HTTPS_PORT
    except ValueError:
        parts, host, port = None, "", 0
    is_malformed = (
        not URL_PATTERN.match(url)
        or parts is None
        or "@" in parts.netloc
        or parts.query
        or parts.fragment
        or not HOST_PATTERN.match(host)
    )
    if is_malformed:
        frappe.throw(malformed or _("Enter the address of the server, starting with https://."))
    if not is_public_host(host, port):
        frappe.throw(_("{0} is not a server Suite can reach.").format(host))
    return url


def is_public_host(host: str, port: int) -> bool:
    """Whether ``host`` resolves now, and only to addresses on the public internet."""

    try:
        get_public_addresses(host, port)
    except (LookupFailedError, PrivateAddressError):
        return False
    return True


def get_public_addresses(host: str, port: int) -> list[tuple]:
    """What ``host`` resolves to, as ``getaddrinfo`` answers it. A caller connects to these, so the
    name is not looked up twice.

    Raises ``LookupFailedError`` when the name does not resolve, which may change by the next
    lookup, and ``PrivateAddressError`` when any address is off the public internet.
    """

    try:
        answers = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (OSError, ValueError) as error:
        raise LookupFailedError(host) from error
    if not all(is_public_address(answer[4][0]) for answer in answers):
        raise PrivateAddressError(host)
    return answers


def is_public_address(text: str) -> bool:
    """Whether ``text`` is an address on the public internet, and so is any IPv4 address inside it.

    A NAT64 address reaches the IPv4 address it carries through a translator, which may be in
    Suite's own network, so it is refused whatever it carries.
    """

    address = ipaddress.ip_address(text)
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped:
            return is_public_address(str(address.ipv4_mapped))
        if any(address in prefix for prefix in NAT64):
            return False
        embedded = [address.sixtofour, *(address.teredo or ())]
        if not all(is_public_address(str(inner)) for inner in embedded if inner):
            return False
    return address.is_global


def require_public(source: Source) -> None:
    """Raises unless the server of ``source`` resolves, now, only to addresses on the public
    internet, as ``get_public_addresses`` does.

    A name can answer differently from one lookup to the next, so this is asked again right before
    each run reads the source, not only when the import is made. An upload has no server.
    """

    if source.is_file:
        return
    if source.url:
        parts = urlsplit(source.url)
        get_public_addresses(parts.hostname or "", parts.port or HTTPS_PORT)
    else:
        get_public_addresses(source.host, source.port)
