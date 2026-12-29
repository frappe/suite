"""Defuse the links a sent message carries over from the one it quotes."""

import re
from urllib.parse import urlsplit

from bs4 import BeautifulSoup, Tag

CARRIED_OVER_CLASSES = ("frappe_mail_quote", "frappe_mail_fwd")
HOST_LIKE_TEXT = re.compile(
    r"^(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,63})(?::\d+)?(?:[/?#]\S*)?$", re.IGNORECASE
)


def unlink_lookalike_links(html: str | None) -> str | None:
    """``html`` with each carried-over link whose text names another host reduced to its text.

    Rspamd scores PHISHING (+4) when a link reads as one host and leads to another, and one is
    common in quoted signatures: Gmail's `e<a href="https://example.com">xample.com</a>` reads as
    `xample.com`. The sender did not write those links, so only the blocks the
    composer carries over are touched; a body without a lookalike comes back unchanged.
    """

    if not html or not any(marker in html for marker in CARRIED_OVER_CLASSES):
        return html

    soup = BeautifulSoup(html, "html.parser")
    lookalikes = [
        link
        for link in soup.find_all("a", href=True)
        if link.find_parent("div", class_=CARRIED_OVER_CLASSES) and is_lookalike_link(link)
    ]
    if not lookalikes:
        return html

    for link in lookalikes:
        link.unwrap()
    return str(soup)


def is_lookalike_link(link: Tag) -> bool:
    """Whether the link's text reads as a host that its http(s) target is not on."""

    if not (match := HOST_LIKE_TEXT.match(link.get_text().strip())):
        return False

    href = str(link["href"]).strip()
    if not href.lower().startswith(("http://", "https://")):
        return False

    try:
        target = urlsplit(href).hostname or ""
    except ValueError:
        return True

    shown, target = (_bare_host(host) for host in (match.group(1), target))
    return not (shown == target or shown.endswith(f".{target}") or target.endswith(f".{shown}"))


def _bare_host(host: str) -> str:
    return host.lower().removeprefix("www.")
