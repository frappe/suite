import json
from unittest.mock import patch
from uuid import uuid4

import frappe

from suite.meet import content_share, media_route
from suite.meet.api import activity, chat, media
from suite.meet.api.test.test_chat import AlternateCallTestCase
from suite.tests.utils import ensure_user

MEMBER = "room-lock-member@example.com"


class TestRoomLock(AlternateCallTestCase):
    """Someone joins after a request first read the room and before it changes it."""

    def setUp(self):
        if frappe.db.db_type != "mariadb":
            self.skipTest("Only MariaDB refuses a lock on a row that changed since it was read")
        super().setUp()
        frappe.db.sql("SET SESSION innodb_snapshot_isolation = ON")
        self.addCleanup(
            frappe.db.sql, "SET SESSION innodb_snapshot_isolation = @@GLOBAL.innodb_snapshot_isolation"
        )

    def after_a_join(self, request, meanwhile=lambda: None):
        frappe.db.commit()
        room = frappe.get_doc("Meet Room", self.room)
        user = frappe.session.user
        joined = f"{uuid4().hex}@example.com"
        with self.secondary_connection():
            other = frappe.get_doc("Meet Room", self.room)
            call = media_route.load(other)
            call["connections"][joined] = {"connection": uuid4().hex, "endpoint": uuid4().hex}
            media_route.save(other, call)
            meanwhile()
            frappe.db.commit()
        frappe.set_user(user)
        result = request(room)
        frappe.db.commit()
        room = frappe.get_doc("Meet Room", self.room)
        self.assertIn(joined, media_route.load(room)["connections"])
        return room, result

    def slot(self, room):
        return media_route.load(room)["connections"][self.host]

    def test_room_changes_keep_the_join(self):
        host = (self.room, self.call_id, self.host_connection)
        room, _ = self.after_a_join(lambda room: room.update_settings(host_only_chat=1))
        self.assertTrue(room.host_only_chat)

        room, _ = self.after_a_join(
            lambda room: media_route.set_away(self.room, media_route.subject(self.host), True)
        )
        self.assertTrue(self.slot(room)["away"])
        room, answer = self.after_a_join(lambda room: media.status(*host))
        self.assertEqual((answer["status"], self.slot(room)["away"]), ("joined", False))

        _, sent = self.after_a_join(lambda room: chat.send(*host, message="hello"))
        self.assertTrue(sent["success"])
        self.after_a_join(lambda room: activity.hand(*host, raised=True))

        guest = self.make_guest()["guest_id"]
        room, _ = self.after_a_join(lambda room: media.control(*host, "mute", guest))
        self.assertTrue(media_route.load(room)["connections"][guest]["mute"])

        with patch("suite.meet.media_route.end_call"):
            room, _ = self.after_a_join(lambda room: room.enable_e2ee())
        self.assertEqual((room.e2ee_enabled, media_route.load(room)["state"]), (1, "ending"))

    def test_sharing_a_document_keeps_the_join(self):
        frappe.set_user("Administrator")
        ensure_user(self.host)
        ensure_user(MEMBER)
        frappe.set_user(self.host)
        self.addCleanup(self.delete_shares)
        self.enterContext(patch.object(content_share.recorder_card, "tell"))
        _, share = self.after_a_join(
            lambda room: content_share.start_new(self.room, "Writer Document", "view")
        )
        name = share["name"]
        _, kept = self.after_a_join(lambda room: content_share.keep_alive(self.room, name))
        self.assertTrue(kept)
        _, changed = self.after_a_join(lambda room: content_share.set_role(self.room, name, "edit"))
        self.assertEqual(changed["role"], "edit")

        room = frappe.get_doc("Meet Room", self.room)
        room.add_user_to_table("members", MEMBER, save=True, ignore_permissions=True)
        frappe.set_user(MEMBER)
        someone_else = json.dumps(["someone-else@example.com"])
        self.after_a_join(
            lambda room: content_share.current(self.room),
            meanwhile=lambda: frappe.db.set_value(content_share.DOCTYPE, name, "granted_users", someone_else),
        )
        granted = frappe.db.get_value(content_share.DOCTYPE, name, "granted_users")
        self.assertEqual(json.loads(granted), ["someone-else@example.com", MEMBER])

        frappe.set_user(self.host)
        self.after_a_join(lambda room: content_share.stop(self.room, name))
        self.assertEqual(frappe.db.get_value(content_share.DOCTYPE, name, "status"), "Ended")

    def delete_shares(self):
        frappe.set_user("Administrator")
        frappe.db.delete(content_share.DOCTYPE, {"meet_room": self.room})
        frappe.db.commit()
