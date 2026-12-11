"""The sender's picture on a Mail push notification.

A device fetches a notification's icon on its own, without the user's session, so the picture is a
guest link. The link carries the sender's address only inside a token sealed with a key of its own,
derived from the site's encryption key: Fernet encrypts it, so the link itself names no one wherever
it is passed or logged, and authenticates it with the time it was made, so a token this site did not
make, or one older than LINK_LIFETIME, names nobody. The token holds one address and the letter
to draw for it, nothing else: it cannot be turned into another sender's picture or any file.

The picture is the one Mail shows for the sender: a site user's own image, when it is a public
picture stored on this site, else the Gravatar image while Gravatar is on, else the sender's
initial in a grey circle, drawn as frappe-ui's Avatar draws it in Mail's list: the first letter of
the sender's name, or of the address when the name has none Inter can draw. Only a push with no
sender address at all keeps Mail's icon. A device draws the icon in a square whatever its shape, so
every picture is sent as a circle: a photo is cropped to its middle square, not squeezed into one. Only Chrome shows the picture; Safari and iOS always show the app's icon.

LINK_LIFETIME is a week. A push service keeps a message for a device that is off or out of reach
for up to four weeks, and the device fetches the icon only when the message arrives, so the link
must outlive the usual delays: a phone switched off over a long weekend, or left behind on a week
away. Mail more than a week old is not news worth a picture, and a link that leaks shows only a
face for that long.
"""

import base64
import hashlib
import hmac
import io
import mimetypes
from dataclasses import dataclass
from functools import cache

import frappe
from cryptography.fernet import Fernet, InvalidToken
from frappe import _
from frappe.core.doctype.file.file import File
from frappe.utils.password import get_encryption_key
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps

from suite.mail.utils import get_config

LINK_LIFETIME = 7 * 24 * 60 * 60
PICTURE_SIZE = 192
ROUTE = "/api/suite/mail/notification-pictures/"
MAIL_ICON = "/assets/suite/mail/frontend/manifest/manifest-icon-192.maskable.png"

_KEY_PURPOSE = b"suite-mail-notification-picture"
_PICTURE_TYPES = frozenset({"image/png", "image/jpeg", "image/gif", "image/webp"})
_AVATAR_FILL = "#F3F3F3"
_AVATAR_INK = "#7C7C7C"
_LETTER_SIZE = PICTURE_SIZE // 2
_SMOOTHING = 4
_UNDRAWABLE = chr(0xFFFF)


@dataclass(frozen=True)
class Picture:
    content: bytes
    mimetype: str


def notification_icon(sender: str | None, name: str | None = None) -> str:
    """The icon for a push about mail from `sender`, called `name`: a link to their picture, or Mail's icon."""
    site = frappe.utils.get_url()
    address = (sender or "").strip().lower()
    if "@" not in address:
        return f"{site}{MAIL_ICON}"
    initial = _initial(name, address)
    if initial or _user_picture(address) or get_config("enable_gravatar"):
        return f"{site}{ROUTE}{_seal(address, initial or '')}"
    return f"{site}{MAIL_ICON}"


def read_picture(token: str) -> Picture:
    """The picture a notification link names.

    Refuses with DoesNotExistError when the link is not one this site made or has expired.
    """
    address, initial = _open(token)
    if address and (file := _user_picture(address)):
        try:
            content = file.get_content()
        except OSError:
            content = None
        if isinstance(content, bytes) and (circle := _circle(content)):
            return Picture(circle, "image/png")
    if address and get_config("enable_gravatar"):
        from suite.mail.api.mail import render_avatar

        if circle := _circle(render_avatar(address, PICTURE_SIZE)):
            return Picture(circle, "image/png")
    if (
        address
        and (font := _font(_LETTER_SIZE * _SMOOTHING))
        and (letter := initial or _initial(None, address))
    ):
        return Picture(_initial_avatar(letter, font), "image/png")
    raise frappe.DoesNotExistError(_("This picture does not exist"))


def _initial(name: str | None, address: str) -> str | None:
    font = _font(_LETTER_SIZE)
    if not font:
        return None
    for source in (name or "", address.split("@", 1)[0]):
        letter = next((char.upper()[:1] for char in source if char.isalnum()), None)
        if letter and _shape(letter, font) != _undrawable(font):
            return letter
    return None


@cache
def _undrawable(font: ImageFont.FreeTypeFont) -> bytes:
    return _shape(_UNDRAWABLE, font)


def _shape(letter: str, font: ImageFont.FreeTypeFont) -> bytes:
    canvas = Image.new("L", (PICTURE_SIZE, PICTURE_SIZE))
    ImageDraw.Draw(canvas).text((0, 0), letter, font=font, fill=255)
    return canvas.tobytes()


def _initial_avatar(letter: str, font: ImageFont.FreeTypeFont) -> bytes:
    side = PICTURE_SIZE * _SMOOTHING
    avatar = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(avatar)
    draw.ellipse((0, 0, side - 1, side - 1), fill=_AVATAR_FILL)
    left, top, right, bottom = draw.textbbox((0, 0), letter, font=font)
    draw.text(((side - right - left) / 2, (side - bottom - top) / 2), letter, font=font, fill=_AVATAR_INK)
    picture = io.BytesIO()
    avatar.resize((PICTURE_SIZE, PICTURE_SIZE), Image.Resampling.LANCZOS).save(picture, "PNG")
    return picture.getvalue()


def _circle(content: bytes) -> bytes | None:
    """The middle square of the image in `content`, as a round PNG. None when it is not an image."""
    try:
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(content))).convert("RGBA")
    except (OSError, ValueError, Image.DecompressionBombError):
        return None
    square = ImageOps.fit(image, (PICTURE_SIZE, PICTURE_SIZE), Image.Resampling.LANCZOS)
    side = PICTURE_SIZE * _SMOOTHING
    mask = Image.new("L", (side, side), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, side - 1, side - 1), fill=255)
    mask = mask.resize((PICTURE_SIZE, PICTURE_SIZE), Image.Resampling.LANCZOS)
    square.putalpha(ImageChops.multiply(square.getchannel("A"), mask))
    picture = io.BytesIO()
    square.save(picture, "PNG")
    return picture.getvalue()


@cache
def _font(size: int) -> ImageFont.FreeTypeFont | None:
    inter = frappe.get_app_path("frappe", "public", "css", "fonts", "inter", "Inter-Medium.woff2")
    try:
        return ImageFont.truetype(inter, size)
    except OSError:
        return None


def _user_picture(address: str) -> File | None:
    image = frappe.db.get_value("User", {"email": address, "enabled": 1}, "user_image")
    if not image or not image.startswith("/files/") or _mimetype(image) not in _PICTURE_TYPES:
        return None
    name = frappe.db.get_value("File", {"file_url": image, "is_private": 0, "is_folder": 0}, "name")
    return frappe.get_doc("File", name) if name else None


def _mimetype(file_url: str) -> str | None:
    return mimetypes.guess_type(file_url)[0]


def _seal(address: str, initial: str) -> str:
    return _fernet().encrypt(f"{address}\n{initial}".encode()).decode()


def _open(token: str) -> tuple[str | None, str | None]:
    try:
        sealed = _fernet().decrypt(token.encode(), ttl=LINK_LIFETIME).decode()
    except InvalidToken:
        return None, None
    address, _newline, initial = sealed.partition("\n")
    return address, initial or None


def _fernet() -> Fernet:
    key = hmac.new(get_encryption_key().encode(), _KEY_PURPOSE, hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))
