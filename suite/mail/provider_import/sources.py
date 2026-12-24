"""Where a provider import reads from: the providers Suite names and the mail server of each."""

import ipaddress
import re
import socket
from dataclasses import dataclass
from typing import Literal

import frappe
from frappe import _
from frappe.utils import validate_email_address

Provider = Literal["Gmail", "iCloud", "Yahoo", "Other"]
PROVIDERS: tuple[Provider, ...] = ("Gmail", "iCloud", "Yahoo", "Other")
HOSTS: dict[Provider, str] = {
    "Gmail": "imap.gmail.com",
    "iCloud": "imap.mail.me.com",
    "Yahoo": "imap.mail.yahoo.com",
}
DEFAULT_PORT = 993
HOST_PATTERN = re.compile(
    r"^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$"
)


@dataclass(frozen=True)
class Source:
    """A mail server reached over IMAP with TLS, and the sign-in name used there."""

    host: str
    port: int
    login: str

    @property
    def url(self) -> str:
        return f"imaps://{self.host}:{self.port}"


def get_source(
    provider: Provider, email_address: str, host: str | None = None, port: int | None = None
) -> Source:
    """The server ``provider`` names, or the given one for ``Other``.

    Refuses a provider Suite does not name, a malformed email address or server name, and a
    server that is not on the public internet: the import connects from Suite's own network, so
    a private address would let a person reach what only Suite may.
    """

    if provider not in PROVIDERS:
        frappe.throw(_("Choose a provider to import from."))
    login = validate_email_address((email_address or "").strip())
    if not login:
        frappe.throw(_("Enter the email address you sign in with at {0}.").format(provider))
    if provider != "Other":
        return Source(HOSTS[provider], DEFAULT_PORT, login)

    host = (host or "").strip().lower()
    port = int(port or DEFAULT_PORT)
    if not HOST_PATTERN.match(host) or not 0 < port < 65536:
        frappe.throw(_("Enter the name of the IMAP server, such as imap.example.com."))
    if not is_public_host(host, port):
        frappe.throw(_("{0} is not a mail server Suite can reach.").format(host))
    return Source(host, port, login)


def is_public_host(host: str, port: int) -> bool:
    """Whether every address ``host`` resolves to is on the public internet."""

    try:
        answers = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        return False
    return bool(answers) and all(ipaddress.ip_address(answer[4][0]).is_global for answer in answers)
