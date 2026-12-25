"""Where a provider import reads from: the kinds of source, the providers Suite names, and the
server of each."""

import ipaddress
import re
import socket
from dataclasses import dataclass
from typing import Literal, TypedDict
from urllib.parse import urlsplit

import frappe
from frappe import _
from frappe.utils import validate_email_address

SourceKind = Literal["IMAP", "CalDAV", "CardDAV", "ManageSieve", "Maildir", "Takeout"]
Provider = Literal["Gmail", "iCloud", "Yahoo", "Other"]
SOURCES: tuple[SourceKind, ...] = ("IMAP", "CalDAV", "CardDAV", "ManageSieve", "Maildir", "Takeout")
PROVIDERS: tuple[Provider, ...] = ("Gmail", "iCloud", "Yahoo", "Other")
FILE_SOURCES: tuple[SourceKind, ...] = ("Maildir", "Takeout")
DAV_SOURCES: tuple[SourceKind, ...] = ("CalDAV", "CardDAV")
PRESETS: dict[SourceKind, dict[Provider, str]] = {
    "IMAP": {"Gmail": "imap.gmail.com", "iCloud": "imap.mail.me.com", "Yahoo": "imap.mail.yahoo.com"},
    "CalDAV": {"iCloud": "https://caldav.icloud.com", "Yahoo": "https://caldav.calendar.yahoo.com"},
    "CardDAV": {"iCloud": "https://contacts.icloud.com", "Yahoo": "https://carddav.address.yahoo.com"},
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


class SourceOption(TypedDict):
    """One kind of source as a person chooses it: the providers Suite knows the server of, the
    port a server of one's own takes unless told otherwise, and whether it is an upload."""

    source: SourceKind
    providers: list[Provider]
    default_port: int | None
    is_upload: bool


@dataclass(frozen=True)
class Source:
    """What one import reads: a server and the sign-in name used there, or a folder of files.

    A mail or filter server is named by ``host`` and ``port``, a calendar or contacts server by
    ``url``, and an uploaded archive by ``path``, where it was extracted.
    """

    kind: SourceKind
    login: str = ""
    host: str = ""
    port: int = 0
    url: str = ""
    path: str = ""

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
        return [*command, f"--url={self.address}", f"--auth-basic={self.login}"]

    @property
    def objects(self) -> str:
        """The types of item this source brings, as Vandelay names them when it writes."""

        return OBJECTS[self.kind]


def get_options() -> list[SourceOption]:
    return [
        SourceOption(
            source=kind,
            providers=list(PRESETS.get(kind, {})),
            default_port=DEFAULT_PORTS.get(kind),
            is_upload=kind in FILE_SOURCES,
        )
        for kind in SOURCES
    ]


def get_source(
    kind: SourceKind,
    provider: Provider,
    login: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
) -> Source:
    """The server ``provider`` names for ``kind``, the given one for ``Other``, or an upload.

    Refuses a kind or provider Suite does not name, a malformed sign-in name, server name or
    address, and a server that is not on the public internet: the import connects from Suite's
    own network, so a private address would let a person reach what only Suite may.
    """

    if kind not in SOURCES:
        frappe.throw(_("Choose what to import."))
    if kind in FILE_SOURCES:
        return Source(kind)
    if provider not in PROVIDERS:
        frappe.throw(_("Choose where to import from."))
    login = get_login(provider, login)
    if provider != "Other":
        return get_preset(kind, provider, login)
    if kind in DAV_SOURCES:
        return Source(kind, login, url=get_public_url(url))
    host, port = get_public_host(kind, host, port)
    return Source(kind, login, host, port)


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


def get_preset(kind: SourceKind, provider: Provider, login: str) -> Source:
    server = PRESETS.get(kind, {}).get(provider)
    if not server:
        frappe.throw(
            _(
                "Calendars and contacts from {0} can't be imported this way. Use a Google Takeout archive."
            ).format(provider)
        )
    if kind in DAV_SOURCES:
        return Source(kind, login, url=server)
    return Source(kind, login, server, DEFAULT_PORTS[kind])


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


def get_public_url(url: str | None) -> str:
    """An ``https`` address with no sign-in inside it, on a server on the public internet."""

    url = (url or "").strip()
    if len(url) > MAX_URL_LENGTH:
        frappe.throw(_("Enter a server address of {0} characters or fewer.").format(MAX_URL_LENGTH))
    try:
        parts = urlsplit(url)
        host, port = (parts.hostname or "").lower(), parts.port or HTTPS_PORT
    except ValueError:
        parts, host, port = None, "", 0
    malformed = (
        not URL_PATTERN.match(url)
        or parts is None
        or "@" in parts.netloc
        or parts.query
        or parts.fragment
        or not HOST_PATTERN.match(host)
    )
    if malformed:
        frappe.throw(_("Enter the address of the server, starting with https://."))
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
