# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""A push about new mail shows the sender's picture through a guest link that names no one.

The device fetches the picture without the user's session, so the link alone must decide: one this
site sealed for a sender, not yet expired, shows that sender's picture; anything else shows nothing.
"""

import io
import time
from unittest import mock
from urllib.parse import urlsplit

import frappe
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client
from frappe.utils.password import encrypt
from PIL import Image

from suite.mail import notification_pictures
from suite.mail.notification_pictures import notification_icon, read_picture
from suite.tests.utils import ensure_user

SENDER = "notification-picture-sender@example.com"
PRIVATE = "notification-picture-private@example.com"
PLAIN = "notification-picture-plain@example.com"
OUTSIDER = "notification-picture-outsider@example.org"
MAIL_ICON = "/assets/suite/mail/frontend/manifest/manifest-icon-192.maskable.png"
RED, GREEN, BLUE = (255, 0, 0, 255), (0, 128, 0, 255), (0, 0, 255, 255)


def _wide_photo() -> bytes:
    """A photo twice as wide as it is tall: a red quarter, a green half, a blue quarter."""
    photo = Image.new("RGB", (400, 200), GREEN[:3])
    photo.paste(RED[:3], (0, 0, 100, 200))
    photo.paste(BLUE[:3], (300, 0, 400, 200))
    content = io.BytesIO()
    photo.save(content, "PNG")
    return content.getvalue()


PNG = _wide_photo()
WEEK = 7 * 24 * 60 * 60


def _shows_the_photo(content: bytes) -> bool:
    return Image.open(io.BytesIO(content)).convert("RGBA").getpixel((96, 96)) == GREEN


def _gravatar(on: bool):
    return mock.patch.object(notification_pictures, "get_config", return_value=on)


class TestNotificationPictures(IntegrationTestCase):
    CLIENT = get_test_client(use_cookies=False)

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user in (SENDER, PRIVATE, PLAIN):
            ensure_user(user)
        cls.files = [cls._picture(SENDER, is_private=0), cls._picture(PRIVATE, is_private=1)]
        frappe.db.commit()

    @classmethod
    def tearDownClass(cls):
        for file in cls.files:
            frappe.delete_doc("File", file, ignore_permissions=True, force=True)
        for user in (SENDER, PRIVATE):
            frappe.db.set_value("User", user, "user_image", None)
        frappe.db.commit()
        super().tearDownClass()

    @staticmethod
    def _picture(user: str, *, is_private: int) -> str:
        file = frappe.get_doc(
            {
                "doctype": "File",
                "file_name": f"{frappe.generate_hash(length=10)}.png",
                "content": PNG,
                "is_private": is_private,
            }
        ).insert(ignore_permissions=True)
        frappe.db.set_value("User", user, "user_image", file.file_url)
        return file.name

    def _fetch(self, link: str):
        frappe.db.commit()
        return make_request(target=self.CLIENT.get, args=(urlsplit(link).path,))

    def test_a_device_without_a_session_gets_a_site_users_picture_from_the_link(self):
        with _gravatar(False):
            link = notification_icon(SENDER.upper())

        self.assertNotIn("notification-picture-sender", link.lower())
        answer = self._fetch(link)
        self.assertEqual(answer.status_code, 200)
        self.assertEqual(answer.mimetype, "image/png")
        self.assertTrue(_shows_the_photo(answer.data))

    def test_a_photo_that_is_not_square_is_cropped_to_a_circle_not_squeezed(self):
        with _gravatar(False):
            token = urlsplit(notification_icon(SENDER)).path.rsplit("/", 1)[1]

        picture = Image.open(io.BytesIO(read_picture(token).content)).convert("RGBA")

        self.assertEqual(picture.size, (192, 192))
        for corner in ((0, 0), (191, 0), (0, 191), (191, 191)):
            self.assertEqual(picture.getpixel(corner)[3], 0)
        for inside in ((4, 96), (96, 96), (187, 96), (96, 4), (96, 187)):
            self.assertEqual(picture.getpixel(inside), GREEN)

    def test_a_link_this_site_did_not_seal_shows_nothing(self):
        with _gravatar(False):
            token = urlsplit(notification_icon(SENDER)).path.rsplit("/", 1)[1]
        flipped = token[:40] + ("A" if token[40] != "A" else "B") + token[41:]
        forged = {
            "tampered": flipped,
            "sealed with the site's own key": encrypt(SENDER),
            "made up": "not-a-token",
        }
        for case, token in forged.items():
            with self.subTest(case):
                answer = self._fetch(f"/api/suite/mail/notification-pictures/{token}")
                self.assertEqual(answer.status_code, 404)
                self.assertFalse(answer.mimetype.startswith("image/"))

    def test_a_push_delivered_days_late_still_shows_the_picture_but_an_expired_link_does_not(self):
        with _gravatar(False):
            token = urlsplit(notification_icon(SENDER)).path.rsplit("/", 1)[1]
        sealed_at = time.time()
        clock = mock.Mock()
        with mock.patch("cryptography.fernet.time", clock):
            clock.time.return_value = sealed_at + 6 * 24 * 60 * 60
            self.assertTrue(_shows_the_photo(read_picture(token).content))

            clock.time.return_value = sealed_at + WEEK + 60
            with self.assertRaises(frappe.DoesNotExistError):
                read_picture(token)

    def test_a_sender_without_a_picture_shows_their_initial_in_a_grey_circle(self):
        senders = {
            "a site user with no picture": PLAIN,
            "a site user whose picture is a private file": PRIVATE,
            "an outside address": OUTSIDER,
        }
        with _gravatar(False):
            for case, sender in senders.items():
                with self.subTest(case):
                    link = notification_icon(sender, "Quinn Example")
                    self.assertNotEqual(urlsplit(link).path, MAIL_ICON)
                    self.assertNotIn("quinn", link.lower())

                    answer = self._fetch(link)
                    self.assertEqual(answer.status_code, 200)
                    self.assertEqual(answer.mimetype, "image/png")
                    avatar = Image.open(io.BytesIO(answer.data)).convert("RGBA")
                    self.assertEqual(avatar.size, (192, 192))
                    self.assertEqual(avatar.getpixel((0, 0))[3], 0)
                    self.assertEqual(avatar.getpixel((8, 96)), (0xF3, 0xF3, 0xF3, 0xFF))

            self.assertEqual(urlsplit(notification_icon(None, "Quinn Example")).path, MAIL_ICON)

    def test_the_tile_shows_the_first_letter_of_the_name_or_else_of_the_address(self):
        def tile(name: str | None) -> bytes:
            return read_picture(urlsplit(notification_icon(OUTSIDER, name)).path.rsplit("/", 1)[1]).content

        with _gravatar(False):
            self.assertEqual(tile("Zed"), tile("zara"))
            self.assertNotEqual(tile("Zed"), tile("Ada"))
            self.assertEqual(tile("山田"), tile("Nina"))
            self.assertEqual(tile(None), tile("Nina"))

    def test_with_gravatar_on_an_outside_sender_shows_their_gravatar(self):
        outsider = f"notification-picture-{frappe.generate_hash(length=10)}@example.org"
        gravatar = mock.Mock(ok=True, content=PNG)
        with (
            _gravatar(True),
            mock.patch("suite.mail.api.mail.get_config", return_value=True),
            mock.patch("suite.mail.api.mail.requests.get", return_value=gravatar),
        ):
            link = notification_icon(outsider)
            picture = read_picture(urlsplit(link).path.rsplit("/", 1)[1])

        self.assertNotIn(outsider.split("@")[0], link)
        self.assertTrue(_shows_the_photo(picture.content))

    def test_a_picture_file_that_is_not_an_image_falls_back_to_the_initial(self):
        with _gravatar(False):
            token = urlsplit(notification_icon(SENDER, "Quinn Example")).path.rsplit("/", 1)[1]
            with mock.patch.object(notification_pictures.File, "get_content", return_value=b"not an image"):
                avatar = Image.open(io.BytesIO(read_picture(token).content)).convert("RGBA")

        self.assertEqual(avatar.getpixel((8, 96)), (0xF3, 0xF3, 0xF3, 0xFF))
