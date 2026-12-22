import base64
import hashlib
import json
import os
import struct
import uuid
from collections.abc import Callable
from unittest.mock import patch

import frappe
import pycrdt
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite import content, drive
from suite.content import capacity, conversions, logged, tables
from suite.content.http import routes
from suite.draw import drive as draw_drive
from suite.draw.content import APP, CONVERTER_BUILD, SCHEMA, turn_on
from suite.draw.content.seed import fill
from suite.draw.patches import store_remaining_pictures
from suite.draw.patches.store_pictures_in_drive import store_pictures
from suite.draw.pictures import move_opened
from suite.tests.utils import ensure_user

OWNER = "draw-collab-owner@example.com"
BOX = {"id": "box-1", "x": 10, "y": 20, "width": 30, "height": 40, "rotation": 0, "cornerRadius": 8}
ARROW = {"id": "arrow-1", "kind": "arrow", "start": {"x": 0, "y": 0}, "end": {"x": 5, "y": 5}, "stroke": None}
PIXEL = base64.b64encode(
    bytes.fromhex(
        "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
        "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
    )
).decode()


def call_route(handler: Callable, node: str, body: bytes = b""):
    headers = {routes.EXPECTED_USER_HEADER: frappe.session.user}
    frappe.local.request = Request(EnvironBuilder(method="POST", data=body, headers=headers).get_environ())
    frappe.local.form_dict = frappe._dict()
    try:
        return handler(node)
    finally:
        frappe.local.request = None


def opened(node: str) -> tuple[dict, pycrdt.Doc]:
    frame = call_route(routes.document_get, node).get_data()
    (length,) = struct.unpack(">I", frame[:4])
    header = json.loads(frame[4 : 4 + length])
    at = 4 + length
    (size,) = struct.unpack(">I", frame[at : at + 4])
    doc: pycrdt.Doc = pycrdt.Doc()
    if size:
        doc.apply_update(frame[at + 4 : at + 4 + size])
    at += 4 + size
    (count,) = struct.unpack(">I", frame[at : at + 4])
    at += 4
    for _ in range(count):
        _rev, size = struct.unpack(">QI", frame[at : at + 12])
        doc.apply_update(frame[at + 12 : at + 12 + size])
        at += 12 + size
    return header, doc


def shapes(doc: pycrdt.Doc, root: str) -> dict[str, dict]:
    return {key: dict(value.to_py()) for key, value in doc.get(root, type=pycrdt.Map).items()}


def drop_log(node: str) -> None:
    found = content.find(APP, node)
    if found:
        for kind in tables.LOG_KINDS:
            frappe.db.sql(f"DELETE FROM `{tables.table(APP, kind)}` WHERE `doc_id` = %s", found.id)
        frappe.db.sql(f"DELETE FROM `{tables.table(APP, 'doc')}` WHERE `id` = %s", found.id)
    frappe.db.sql(f"DELETE FROM `{tables.table(APP, 'conversion')}` WHERE `node` = %s", node)


class LiveDrawingCase(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)
        logged.ensure_tables()
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        turn_on()
        frappe.db.commit()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")

    def new_drawing(self) -> str:
        root = frappe.db.get_value("Drive Root", drive.ensure_personal_root(OWNER), "node")
        node = drive.create_document(root, f"Board {uuid.uuid4().hex[:8]}", content_doctype="Drawing")
        frappe.db.commit()
        self.addCleanup(frappe.db.commit)
        self.addCleanup(drop_log, node)
        return node

    def old_drawing(self, scene: dict) -> str:
        node = self.new_drawing()
        drop_log(node)
        docname = frappe.db.get_value("Drawing", {"node": node})
        frappe.db.set_value("Drawing", docname, "content", json.dumps(scene))
        frappe.db.commit()
        return node

    def push(self, node: str, change: Callable[[pycrdt.Doc], None]) -> int:
        sid = uuid.uuid4().hex
        session = call_route(routes.sessions_post, node, json.dumps({"sid": sid}).encode())
        client_id = json.loads(session.get_data())["client_id"]
        header, state = opened(node)
        doc: pycrdt.Doc = pycrdt.Doc(client_id=client_id)
        doc.apply_update(state.get_update())
        seen = doc.get_state()
        change(doc)
        payload = doc.get_update(seen)
        fields = {
            "lineage": header["lineage"],
            "expected_user": frappe.session.user,
            "sid": sid,
            "from": 1,
            "to": 1,
            "cid": client_id,
            "seen_rev": 0,
            "schema": SCHEMA.version,
            "shas": [hashlib.sha256(payload).hexdigest()],
        }
        encoded = json.dumps(fields).encode()
        response = call_route(routes.updates_post, node, struct.pack(">I", len(encoded)) + encoded + payload)
        return response.status_code


class TestLiveDrawings(LiveDrawingCase):
    def test_a_starter_scene_opens_with_each_shape_under_its_id(self):
        node = self.new_drawing()

        fill(node, {"rectangles": [BOX], "lines": [ARROW]})
        frappe.db.commit()

        _header, doc = opened(node)
        self.assertEqual(shapes(doc, "rectangles"), {"box-1": {k: v for k, v in BOX.items() if k != "id"}})
        self.assertEqual(shapes(doc, "lines")["arrow-1"]["stroke"], None)

    def test_a_shape_with_a_field_the_canvas_does_not_draw_is_refused(self):
        node = self.new_drawing()

        def add(fields: dict) -> Callable[[pycrdt.Doc], None]:
            return lambda doc: doc.get("rectangles", type=pycrdt.Map).__setitem__(
                f"box-{uuid.uuid4().hex[:6]}", pycrdt.Map(fields)
            )

        self.assertEqual(self.push(node, add({"x": 1, "y": 2})), 200)
        self.assertNotEqual(self.push(node, add({"x": 1, "script": "alert(1)"})), 200)


class TestDrawingThroughAShareLink(LiveDrawingCase):
    def as_guest(self, handler: Callable, node: str, code: str, body: bytes = b""):
        headers = {routes.EXPECTED_USER_HEADER: "Guest", "X-Drive-Links": code}
        frappe.local.request = Request(
            EnvironBuilder(method="POST", data=body, headers=headers).get_environ()
        )
        frappe.local.form_dict = frappe._dict()
        frappe.set_user("Guest")
        try:
            return handler(node)
        finally:
            frappe.local.request = None
            frappe.set_user(OWNER)

    def linked_drawing(self, role: int) -> tuple[str, str]:
        node = self.new_drawing()
        fill(node, {"rectangles": [BOX], "lines": [ARROW]})
        link = drive.create_link(node, role, expires_on=add_to_date(now_datetime(), days=1))
        frappe.db.commit()
        self.addCleanup(drive.revoke_link, link["grant"])
        return node, link["token"]

    def test_a_guest_with_a_view_link_opens_the_drawing_and_sees_every_shape(self):
        node, code = self.linked_drawing(drive.READ)

        frame = self.as_guest(routes.document_get, node, code).get_data()

        self.assertIn(b"box-1", frame)
        self.assertIn(b"arrow-1", frame)

    def test_a_guest_cannot_edit_a_drawing_even_through_an_edit_link(self):
        node, code = self.linked_drawing(drive.EDIT)
        body = json.dumps({"sid": uuid.uuid4().hex}).encode()

        self.assertEqual(self.as_guest(routes.document_get, node, code).status_code, 200)
        session = self.as_guest(routes.sessions_post, node, code, body)
        header, state = opened(node)
        doc: pycrdt.Doc = pycrdt.Doc()
        doc.apply_update(state.get_update())
        seen = doc.get_state()
        doc.get("rectangles", type=pycrdt.Map)["guest-box"] = pycrdt.Map({"x": 1, "y": 2})
        payload = doc.get_update(seen)
        fields = json.dumps(
            {
                "lineage": header["lineage"],
                "expected_user": "Guest",
                "sid": uuid.uuid4().hex,
                "from": 1,
                "to": 1,
                "cid": 1,
                "seen_rev": 0,
                "schema": SCHEMA.version,
                "shas": [hashlib.sha256(payload).hexdigest()],
            }
        ).encode()
        update = self.as_guest(
            routes.updates_post, node, code, struct.pack(">I", len(fields)) + fields + payload
        )

        self.assertEqual((session.status_code, update.status_code), (401, 401))
        _header, doc = opened(node)
        self.assertEqual(set(shapes(doc, "rectangles")), {"box-1"})


class TestConvertingOldDrawings(LiveDrawingCase):
    def setUp(self):
        super().setUp()
        if not CONVERTER_BUILD.is_file():
            self.skipTest("needs the built converter bundle")
        job = patch.object(frappe.local, "job", frappe._dict(job_name="test_draw_content"), create=True)
        job.start()
        self.addCleanup(job.stop)

    def test_an_old_drawing_converts_keeping_every_shape(self):
        node = self.old_drawing({"rectangles": [BOX], "lines": [ARROW]})
        self.assertEqual(frappe.get_attr("suite.draw.get_drawing")(node)["conversion"]["state"], "pending")

        frappe.set_user("Administrator")
        self.assertEqual(conversions.convert_document(APP, node), "converted")
        frappe.set_user(OWNER)

        _header, doc = opened(node)
        self.assertEqual(shapes(doc, "rectangles")["box-1"]["width"], 30)
        self.assertEqual(shapes(doc, "lines")["arrow-1"]["end"], {"x": 5, "y": 5})

    def test_an_unreadable_old_scene_is_refused_and_stays_readable(self):
        node = self.old_drawing({"rectangles": [{"id": "bad", "x": "left"}], "lines": []})

        frappe.set_user("Administrator")
        self.assertEqual(conversions.convert_document(APP, node), "check")
        frappe.set_user(OWNER)

        self.assertIsNone(content.find(APP, node))
        self.assertEqual(frappe.get_attr("suite.draw.get_drawing")(node)["conversion"]["state"], "refused")


class TestPicturesMoveIntoDrive(LiveDrawingCase):
    def test_an_embedded_picture_becomes_a_file_below_the_drawing(self):
        wrapped = f"{PIXEL[:20]}\n{PIXEL[20:]}"
        picture = {**BOX, "id": "pic", "kind": "image", "src": f"data:image/png;base64,{wrapped}"}
        node = self.old_drawing({"rectangles": [picture, {**picture, "id": "copy"}], "lines": []})
        docname = frappe.db.get_value("Drawing", {"node": node})

        frappe.set_user("Administrator")
        self.assertEqual(store_pictures(docname, node), 1)

        scene = json.loads(frappe.db.get_value("Drawing", docname, "content"))
        sources = {shape["src"] for shape in scene["rectangles"]}
        self.assertEqual(len(sources), 1)
        [media] = sources
        self.assertEqual(frappe.db.get_value("Drive Node", media, "parent_node"), node)
        self.assertEqual(draw_drive.used_nodes(docname), {media})


def big_picture(index: int) -> dict:
    picture = bytes.fromhex("89504e470d0a1a0a") + os.urandom(1_100_000)
    source = f"data:image/png;base64,{base64.b64encode(picture).decode()}"
    return {**BOX, "id": f"pic-{index}", "x": index * 50, "kind": "image", "src": source}


def without_sources(scene: dict) -> dict:
    return {
        root: [{key: value for key, value in shape.items() if key != "src"} for shape in scene[root]]
        for root in ("rectangles", "lines")
    }


class TestDrawingsPastTheCap(LiveDrawingCase):
    def setUp(self):
        super().setUp()
        job = patch.object(frappe.local, "job", frappe._dict(job_name="test_draw_content"), create=True)
        job.start()
        self.addCleanup(job.stop)

    def converts(self) -> bool:
        return CONVERTER_BUILD.is_file()

    def run_patch(self, docname: str, node: str) -> None:
        every = frappe.get_all

        def only_this(doctype: str, *args, **kwargs):
            if doctype == "Drawing":
                return [frappe._dict(name=docname, node=node)]
            return every(doctype, *args, **kwargs)

        with patch.object(frappe, "get_all", side_effect=only_this):
            store_remaining_pictures.execute()
        frappe.db.commit()

    def test_pictures_that_push_a_drawing_past_the_cap_move_on_a_rerun_and_it_converts(self):
        scene = {"rectangles": [BOX, *(big_picture(index) for index in range(4))], "lines": [ARROW]}
        self.assertGreater(len(json.dumps(scene)), capacity.STATE_MAX)
        node = self.old_drawing(scene)
        docname = frappe.db.get_value("Drawing", {"node": node})

        frappe.set_user("Administrator")
        if self.converts():
            self.assertEqual(conversions.convert_document(APP, node), "too_large")

        self.run_patch(docname, node)
        once = frappe.db.get_value("Drawing", docname, "content")
        files = set(frappe.get_all("Drive Node", filters={"parent_node": node}, pluck="name"))

        self.run_patch(docname, node)
        self.assertEqual(frappe.db.get_value("Drawing", docname, "content"), once)
        self.assertEqual(
            set(frappe.get_all("Drive Node", filters={"parent_node": node}, pluck="name")), files
        )

        moved = json.loads(once)
        self.assertEqual(without_sources(moved), without_sources(scene))
        self.assertEqual(moved["rectangles"][0], BOX)
        pictures = {shape["src"] for shape in moved["rectangles"][1:]}
        self.assertEqual(pictures, files)
        self.assertEqual(len(files), 4)

        if self.converts():
            self.assertEqual(conversions.convert_document(APP, node), "converted")
            frappe.set_user(OWNER)
            _header, doc = opened(node)
            self.assertEqual({shapes(doc, "rectangles")[f"pic-{index}"]["src"] for index in range(4)}, files)

    def test_an_opened_drawing_moves_its_pictures_then_converts(self):
        picture = {**BOX, "id": "pic", "kind": "image", "src": f"data:image/png;base64,{PIXEL}"}
        node = self.old_drawing({"rectangles": [picture], "lines": []})
        docname = frappe.db.get_value("Drawing", {"node": node})
        frappe.cache.delete_value(f"suite-draw-move-pictures-{node}")

        with patch.object(frappe, "enqueue") as enqueue:
            body = frappe.get_attr("suite.draw.get_drawing")(node)
        self.assertEqual(body["conversion"]["state"], "pending")
        self.assertEqual(enqueue.call_args.kwargs["node"], node)

        move_opened(docname, node)
        frappe.set_user(OWNER)

        [media] = draw_drive.used_nodes(docname)
        self.assertEqual(frappe.db.get_value("Drive Node", media, "parent_node"), node)
        if self.converts():
            _header, doc = opened(node)
            self.assertEqual(shapes(doc, "rectangles")["pic"]["src"], media)

    def test_a_drawing_too_large_without_pictures_says_so_to_its_owner(self):
        if not self.converts():
            self.skipTest("needs the built converter bundle")
        words = {**BOX, "id": "words", "kind": "text", "text": "x" * (capacity.STATE_MAX + 1), "fontSize": 16}
        node = self.old_drawing({"rectangles": [words], "lines": []})

        frappe.set_user("Administrator")
        self.assertEqual(conversions.convert_document(APP, node), "too_large")
        frappe.set_user(OWNER)

        conversion = frappe.get_attr("suite.draw.get_drawing")(node)["conversion"]
        self.assertEqual(conversion, {"state": "refused", "reason": "too_large"})
