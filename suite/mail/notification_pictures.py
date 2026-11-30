"""The sender's picture on a Mail push notification.

A device fetches a notification's icon on its own, without the user's session, so the picture is a
guest link. The link carries the sender's address only inside a token sealed with a key of its own,
derived from the site's encryption key: Fernet encrypts it, so the link itself names no one wherever
it is passed or logged, and authenticates it with the time it was made, so a token this site did not
make, or one older than LINK_LIFETIME, names nobody. The token names one address and nothing else:
it cannot be turned into another sender's picture or any file.

The picture is the one Mail shows for the sender: a site user's own image, when it is a public
picture stored on this site, else the Gravatar image while Gravatar is on. With neither, the
notification keeps Mail's icon. Only Chrome shows it; Safari and iOS always show the app's icon.

LINK_LIFETIME is a week. A push service keeps a message for a device that is off or out of reach
for up to four weeks, and the device fetches the icon only when the message arrives, so the link
must outlive the usual delays: a phone switched off over a long weekend, or left behind on a week
away. Mail more than a week old is not news worth a picture, and a link that leaks shows only a
face for that long.
"""

import base64
import hashlib
import hmac
import mimetypes
from dataclasses import dataclass

import frappe
from cryptography.fernet import Fernet, InvalidToken
from frappe import _
from frappe.core.doctype.file.file import File
from frappe.utils.password import get_encryption_key

from suite.mail.utils import get_config

LINK_LIFETIME = 7 * 24 * 60 * 60
PICTURE_SIZE = 192
ROUTE = "/api/suite/mail/notification-pictures/"
MAIL_ICON = "/assets/suite/mail/frontend/manifest/manifest-icon-192.maskable.png"

_KEY_PURPOSE = b"suite-mail-notification-picture"
_PICTURE_TYPES = frozenset({"image/png", "image/jpeg", "image/gif", "image/webp"})


@dataclass(frozen=True)
class Picture:
    content: bytes
    mimetype: str


def notification_icon(sender: str | None) -> str:
    """The icon for a push about mail from `sender`: a link to their picture, or Mail's icon."""
    site = frappe.utils.get_url()
    address = (sender or "").strip().lower()
    if "@" in address and (_user_picture(address) or get_config("enable_gravatar")):
        return f"{site}{ROUTE}{_seal(address)}"
    return f"{site}{MAIL_ICON}"


def read_picture(token: str) -> Picture:
    """The picture a notification link names.

    Refuses with DoesNotExistError when the link is not one this site made, has expired, or names a
    sender who no longer has a picture.
    """
    address = _open(token)
    if address and (file := _user_picture(address)):
        try:
            content = file.get_content()
        except OSError:
            content = None
        if isinstance(content, bytes):
            return Picture(content, _mimetype(file.file_url))
    if address and get_config("enable_gravatar"):
        from suite.mail.api.mail import render_avatar

        return Picture(render_avatar(address, PICTURE_SIZE), "image/png")
    raise frappe.DoesNotExistError(_("This picture does not exist"))


def _user_picture(address: str) -> File | None:
    image = frappe.db.get_value("User", {"name": address, "enabled": 1}, "user_image")
    if not image or not image.startswith("/files/") or _mimetype(image) not in _PICTURE_TYPES:
        return None
    name = frappe.db.get_value("File", {"file_url": image, "is_private": 0, "is_folder": 0}, "name")
    return frappe.get_doc("File", name) if name else None


def _mimetype(file_url: str) -> str | None:
    return mimetypes.guess_type(file_url)[0]


def _seal(address: str) -> str:
    return _fernet().encrypt(address.encode()).decode()


def _open(token: str) -> str | None:
    try:
        return _fernet().decrypt(token.encode(), ttl=LINK_LIFETIME).decode()
    except InvalidToken:
        return None


def _fernet() -> Fernet:
    key = hmac.new(get_encryption_key().encode(), _KEY_PURPOSE, hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))
