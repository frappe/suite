# Copyright (c) 2024, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from contextlib import contextmanager
from pathlib import Path

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.exceptions import Forbidden, NotFound, RequestedRangeNotSatisfiable
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.slides.api.file import get_media_response, get_reference_presentations, validate_media_file
from suite.slides.tests.utils import (
    PNG_1PX,
    make_presentation,
    make_private,
    make_private_image,
    make_public,
    node_of,
    share,
    unique_bytes,
)
from suite.tests.utils import ensure_user

OWNER = "media-owner@example.com"
OTHER_USER = "media-other@example.com"


class TestMediaFileAccess(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)
        ensure_user(OTHER_USER)

        with cls.set_user(OWNER):
            cls.presentation = make_presentation("Media Access Test")
            cls.file = make_private_image(cls.presentation.name)

    def test_owner_can_access(self):
        with self.set_user(OWNER):
            self.assertIsNone(validate_media_file(self.file.file_url, self.presentation.name))

    def test_other_user_forbidden(self):
        with self.set_user(OTHER_USER):
            with self.assertRaises(Forbidden):
                validate_media_file(self.file.file_url, self.presentation.name)

    def test_guest_forbidden(self):
        with self.set_user("Guest"):
            with self.assertRaises(Forbidden):
                validate_media_file(self.file.file_url, self.presentation.name)

    def test_guest_can_access_file_of_public_presentation(self):
        with self.set_user(OWNER):
            presentation = make_presentation("Public Media Test")
            file = make_private_image(presentation.name)
            make_public(presentation.name)

        with self.set_user("Guest"):
            self.assertIsNone(validate_media_file(file.file_url, presentation.name))

    def test_missing_presentation_is_forbidden(self):
        with self.set_user(OWNER):
            self.assertRaises(Forbidden, validate_media_file, self.file.file_url)

    def test_a_public_presentation_sharing_the_url_grants_nothing(self):
        with self.set_user(OWNER):
            files = self.make_shared_url("Sibling Media")
            make_public(files[1].attached_to_name)

        with self.set_user("Guest"):
            self.assertIsNone(validate_media_file(files[1].file_url, files[1].attached_to_name))
            with self.assertRaises(Forbidden):
                validate_media_file(files[0].file_url, files[0].attached_to_name)

    def test_presentation_arg_grants_nothing_on_its_own(self):
        with self.set_user(OTHER_USER):
            own = make_presentation("Unrelated Presentation")
            with self.assertRaises(Forbidden):
                validate_media_file(self.file.file_url, own.name)

    def test_a_linked_template_is_read_by_its_grant_and_not_by_its_flag(self):
        """§8.10: who may use a template is the grant on its node, and nothing else.

        The legacy shortcut below (`is_template_media`) treated every template
        as world-readable. It reads `Presentation.is_template`, which §14.7
        freezes and moves to the node, so it can never fire for a linked deck.
        A guest is refused; the `$GENERAL` READ grant §14.7 gives a migrated
        template is what opens it, and `$GENERAL` is every signed-in user, not
        a guest.
        """
        template, file = self.make_template("Granted Template")

        with self.set_user("Guest"):
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, template.name)

        with self.set_user(OTHER_USER):
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, template.name)

        with self.set_user(OWNER):
            share(template.name, "$GENERAL")

        with self.set_user(OTHER_USER):
            self.assertIsNone(validate_media_file(file.file_url, template.name))

        with self.set_user("Guest"):
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, template.name)

    def test_a_template_grant_does_not_travel_to_a_deck_built_from_it(self):
        """The retired shortcut let any readable deck serve any template's media.

        `Drive Grant` is per node (§1): a deck built from a template holds its
        own copied media nodes, so naming the deck must not unlock a file url
        that only the template holds.
        """
        template, file = self.make_template("Media Template")
        with self.set_user(OWNER):
            share(template.name, "$GENERAL")

        with self.set_user(OTHER_USER):
            presentation = make_presentation("Built From Template")
            make_public(presentation.name)

            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, presentation.name)

        with self.set_user("Guest"):
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, presentation.name)

    def test_template_media_still_needs_a_readable_presentation(self):
        template, file = self.make_template("Gated Template")
        with self.set_user(OWNER):
            share(template.name, "$GENERAL")

        with self.set_user(OTHER_USER):
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url)
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, self.presentation.name)

    def test_a_readable_presentation_does_not_unlock_private_media(self):
        with self.set_user(OTHER_USER):
            presentation = make_presentation("Public But Unrelated")
            make_public(presentation.name)

        with self.set_user("Guest"):
            with self.assertRaises(Forbidden):
                validate_media_file(self.file.file_url, presentation.name)

    def test_composite_resolves_to_the_presentations_it_shows(self):
        with self.set_user(OWNER):
            source = make_presentation("Composite Source")
            file = make_private_image(source.name)
            make_public(source.name)

            composite = make_presentation("Composite")
            composite.is_composite = 1
            composite.append("reference_presentations", {"presentation": source.name})
            composite.save()

        self.assertEqual(get_reference_presentations(composite.name), {source.name})

        with self.set_user("Guest"):
            self.assertIsNone(validate_media_file(file.file_url, composite.name))

    def test_composite_shows_the_media_of_a_template_it_references(self):
        """A composite that references a template resolves through the reference.

        The viewer names only the composite, so the template has to be reached
        through `get_reference_presentations` and read on its own grant — the
        ordinary arm, not the retired world-readable-template shortcut.
        """
        template, file = self.make_template("Referenced Template")
        with self.set_user(OWNER):
            share(template.name, "$GENERAL")

        with self.set_user(OTHER_USER):
            composite = make_presentation(
                "Composite Of Templated",
                is_composite=1,
                reference_presentations=[{"presentation": template.name}],
            )

            self.assertIsNone(validate_media_file(file.file_url, composite.name))

    def test_a_reference_made_private_later_keeps_its_own_media_private(self):
        with self.set_user(OWNER):
            source = make_presentation("Reference Made Private")
            file = make_private_image(source.name)
            make_public(source.name)

            composite = make_presentation("Composite Of Private")
            composite.is_composite = 1
            composite.append("reference_presentations", {"presentation": source.name})
            composite.save()

            make_private(source.name)

        with self.set_user("Guest"):
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, composite.name)

    def test_a_remote_file_url_cannot_traverse_to_a_private_file(self):
        with self.set_user(OTHER_USER):
            mine = make_presentation("Traversal")
            file = frappe.get_doc(
                {
                    "doctype": "File",
                    "file_name": "stolen.png",
                    "file_url": "/api/method/../.." + self.file.file_url,
                    "attached_to_doctype": "Presentation",
                    "attached_to_name": mine.name,
                }
            ).insert()
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, mine.name)

    def test_a_malformed_media_url_answers_forbidden_to_guests(self):
        urls = (
            "/api/method/../../private/files/no-such-file.png",
            "/api/method/../.." + self.file.file_url,
        )
        with self.set_user("Guest"):
            for url in urls:
                with self.subTest(url=url), self.assertRaises(Forbidden):
                    validate_media_file(url)

    def test_a_legacy_template_file_opens_only_with_read_on_the_template(self):
        with self.set_user(OWNER):
            template = make_presentation("Legacy Private Template", is_template=True)
            file = make_private_image(template.name)
            frappe.db.set_value("Presentation", template.name, "is_template", 1)
        with self.set_user(OTHER_USER):
            public = make_presentation("Public Viewer")
            make_public(public.name)
        with self.set_user("Guest"):
            with self.assertRaises(Forbidden):
                validate_media_file(file.file_url, public.name)
        with self.set_user(OWNER):
            share(template.name, "$PUBLIC")
        with self.set_user("Guest"):
            self.assertIsNone(validate_media_file(file.file_url, public.name))

    def test_unknown_url_not_found(self):
        with self.set_user(OWNER):
            with self.assertRaises(NotFound):
                validate_media_file("/private/files/no-such-file.png")

    def make_lookalikes(self, attacker_presentation):
        """The victim's private image, and the attacker's at a name the file_url column
        treats as equal. The disk does not, so they are different files."""
        tag = frappe.generate_hash(length=8)
        for theirs, mine in (
            (f"Salary{tag}.png", f"salary{tag}.png"),
            (f"résumé{tag}.png", f"resume{tag}.png"),
        ):
            with self.set_user(OWNER):
                secret = make_private_image(self.presentation.name, file_name=theirs)
            with self.set_user(OTHER_USER):
                own = make_private_image(attacker_presentation, file_name=mine)
            self.assertNotEqual(own.file_url, secret.file_url)
            yield secret, own

    def test_a_lookalike_name_on_my_presentation_grants_nothing(self):
        with self.set_user(OTHER_USER):
            mine = make_presentation(f"Lookalike {frappe.generate_hash(length=8)}")
        for secret, own in self.make_lookalikes(mine.name):
            with self.set_user(OTHER_USER), self.subTest(url=secret.file_url):
                self.assertIsNone(validate_media_file(own.file_url, mine.name))
                with self.assertRaises(Forbidden):
                    validate_media_file(secret.file_url, mine.name)

    def test_a_lookalike_name_on_a_template_grants_nothing(self):
        with self.set_user(OTHER_USER):
            mine = make_presentation("Lookalike Viewer")
            template = make_presentation(f"Lookalike {frappe.generate_hash(length=8)}", is_template=True)
        for secret, _own in self.make_lookalikes(template.name):
            with self.set_user(OTHER_USER), self.subTest(url=secret.file_url):
                with self.assertRaises(Forbidden):
                    validate_media_file(secret.file_url, mine.name)

    def test_a_lookalike_of_a_held_url_is_forbidden(self):
        with self.set_user(OWNER):
            with self.assertRaises(Forbidden):
                validate_media_file(self.file.file_url.upper())

    def make_template(self, title):
        """One linked template deck: `is_template` on the node, never on the column.

        §14.7 moves the flag to `Drive Node` and gives a migrated template a
        `$GENERAL` READ grant. The grant is left to the caller, so a case can
        assert what the ungranted state answers first.
        """
        with self.set_user(OWNER):
            template = make_presentation(title, is_template=True)
            file = make_private_image(template.name)

        self.assertFalse(frappe.db.get_value("Presentation", template.name, "is_template"))
        self.assertTrue(frappe.db.get_value("Drive Node", node_of(template.name), "is_template"))
        return template, file

    def make_shared_url(self, title):
        """Two presentations holding the same image, which frappe stores once and
        references from a File row per presentation."""
        content = unique_bytes(PNG_1PX)
        files = [
            make_private_image(make_presentation(f"{title} {i}").name, content=content) for i in range(2)
        ]
        self.assertEqual(files[0].file_url, files[1].file_url)
        return files


@contextmanager
def media_request(headers=None):
    had_request = hasattr(frappe.local, "request")
    previous = getattr(frappe.local, "request", None)
    frappe.local.request = Request(EnvironBuilder(headers=headers or {}).get_environ())
    try:
        yield
    finally:
        if had_request:
            frappe.local.request = previous
        else:
            del frappe.local.request


def read_body(response):
    response.direct_passthrough = False
    return response.get_data()


class TestMediaRanges(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)
        cls.content = unique_bytes(PNG_1PX) + bytes(range(256)) * 4
        with cls.set_user(OWNER):
            presentation = make_presentation("Media Range Test")
            cls.file = make_private_image(presentation.name, content=cls.content)

    def respond(self, range_header=None):
        headers = {"Range": range_header} if range_header else {}
        with media_request(headers):
            return get_media_response(self.file.file_url)

    def test_full_file(self):
        response = self.respond()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Accept-Ranges"], "bytes")
        self.assertEqual(int(response.headers["Content-Length"]), len(self.content))
        self.assertEqual(response.mimetype, "image/png")
        self.assertEqual(read_body(response), self.content)

    def assert_range(self, header, start, end):
        response = self.respond(header)
        size = len(self.content)
        self.assertEqual(response.status_code, 206)
        self.assertEqual(response.headers["Content-Range"], f"bytes {start}-{end}/{size}")
        self.assertEqual(int(response.headers["Content-Length"]), end - start + 1)
        self.assertEqual(read_body(response), self.content[start : end + 1])

    def test_leading_range(self):
        self.assert_range("bytes=0-99", 0, 99)

    def test_open_ended_range(self):
        self.assert_range("bytes=100-", 100, len(self.content) - 1)

    def test_suffix_range(self):
        size = len(self.content)
        self.assert_range("bytes=-100", size - 100, size - 1)

    def test_single_byte_range(self):
        self.assert_range("bytes=0-0", 0, 0)

    def test_a_file_kept_on_disk_runs_no_script_and_stays_inside_the_files_folders(self):
        name = frappe.generate_hash(length=10)
        for extension, disposition in (("png", "inline"), ("svg", "attachment"), ("html", "attachment")):
            path = Path(frappe.get_site_path("private", "files", f"{name}.{extension}"))
            path.write_bytes(b"<svg/>")
            self.addCleanup(path.unlink)
            with self.subTest(extension=extension), media_request():
                response = get_media_response(f"/private/files/{name}.{extension}")
                self.assertTrue(response.headers.get("Content-Disposition", "inline").startswith(disposition))
                self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
                read_body(response)

        name = frappe.generate_hash(length=10)
        path = Path(frappe.get_site_path("private", "files", f"{name}.png"))
        path.write_bytes(b"<svg/>")
        self.addCleanup(path.unlink)
        for traversal in (
            "/private/files/../../site_config.json",
            f"/files/../../private/files/{name}.png",
            f"/api/method/../../private/files/{name}.png",
            f"/private/files/../../private/files/{name}.png",
        ):
            with self.subTest(traversal=traversal), media_request(), self.assertRaises(NotFound):
                get_media_response(traversal)

    def test_range_past_the_end_is_unsatisfiable(self):
        with self.assertRaises(RequestedRangeNotSatisfiable):
            self.respond(f"bytes={len(self.content)}-")
