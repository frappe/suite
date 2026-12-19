"""Default names for new passkeys and security keys.

People never name a credential up front. The name comes from the authenticator's
AAGUID when it identifies a known passkey provider, then from the browser and OS
that registered it, then from the credential kind.
"""

from __future__ import annotations

from typing import Literal

from frappe import _

_KNOWN_AAGUIDS: dict[str, str] = {
    "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "iCloud Keychain",
    "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": "iCloud Keychain",
    "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
    "adce0002-35bc-c60a-648b-0b25f1f05503": "Chrome on Mac",
    "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
    "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
    "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
    "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
    "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
    "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
    "50726f74-6f6e-5061-7373-50726f746f6e": "Proton Pass",
    "fdb141b2-5d84-443e-8a35-4698c205a502": "KeePassXC",
    "53414d53-554e-4700-0000-000000000000": "Samsung Pass",
}

_BROWSERS = (
    ("Edg", "Edge"),
    ("Firefox/", "Firefox"),
    ("FxiOS/", "Firefox"),
    ("CriOS/", "Chrome"),
    ("Chrome/", "Chrome"),
    ("Safari/", "Safari"),
)
_SYSTEMS = (
    ("iPhone", "iPhone"),
    ("iPad", "iPad"),
    ("Android", "Android"),
    ("CrOS", "ChromeOS"),
    ("Mac OS X", "macOS"),
    ("Windows", "Windows"),
    ("Linux", "Linux"),
)


def default_label(*, aaguid: str, user_agent: str | None, mode: Literal["passkey", "security_key"]) -> str:
    """Name a credential the way people recognise it in a list."""
    known = _KNOWN_AAGUIDS.get(aaguid.strip().lower())
    if known:
        return known
    if mode == "passkey":
        described = describe_user_agent(user_agent or "")
        if described:
            return described
        return _("Passkey")
    return _("Security key")


def describe_user_agent(user_agent: str) -> str:
    """Name a browser the way people recognise it, such as "Chrome on macOS"."""
    browser = next((name for token, name in _BROWSERS if token in user_agent), "")
    system = next((name for token, name in _SYSTEMS if token in user_agent), "")
    if browser and system:
        return _("{0} on {1}").format(browser, system)
    return browser or system
