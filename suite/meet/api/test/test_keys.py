from unittest.mock import patch
from uuid import uuid4

import frappe

from suite.meet import media_route
from suite.meet.api import activity, chat, keys, media
from suite.meet.api.test.test_chat import AlternateCallTestCase


class TestCallKeys(AlternateCallTestCase):
    def setUp(self):
        super().setUp()
        self.call["encrypted"] = True
        media_route.save(frappe.get_doc("Meet Room", self.room), self.call)
        frappe.db.commit()

    def offer(self, member, sender_id):
        return keys.offer(**member, sender_id=sender_id, key_package=f"package-{sender_id}")["accepted"]

    def keyed(self, member):
        return {item["sender_id"] for item in keys.changes(**member, after=0)["members"] if item["keyed"]}

    def test_each_epoch_is_written_once_by_a_member_who_holds_the_key(self):
        first, second, third = (self.make_guest() for _ in range(3))
        frappe.set_user("Guest")
        self.assertTrue(self.offer(first, 1))
        self.assertFalse(self.offer(second, 1))
        self.assertTrue(self.offer(second, 2))

        self.assertTrue(keys.commit(**first, epoch=1, joined=[])["accepted"])
        self.assertFalse(keys.commit(**second, epoch=1, joined=[])["accepted"])
        self.assertFalse(keys.commit(**second, epoch=2, joined=[], commit="outsider")["accepted"])
        self.assertFalse(keys.commit(**first, epoch=3, joined=[], commit="gap")["accepted"])
        self.assertFalse(keys.commit(**third, epoch=2, joined=[])["accepted"])
        for joined in ([3], [1], [2, 2]):
            with self.subTest(joined=joined):
                self.assertFalse(
                    keys.commit(**first, epoch=2, joined=joined, commit="add", welcome="hello")["accepted"]
                )
        with patch("frappe.publish_realtime") as publish:
            accepted = keys.commit(**first, epoch=2, joined=[2], commit="add", welcome="hello")
        self.assertTrue(accepted["accepted"])
        self.assertEqual(publish.call_args.args[1]["events"], [["keys:changed", {}]])
        self.assertFalse(keys.commit(**second, epoch=2, joined=[], commit="late")["accepted"])

        self.assertEqual(self.keyed(first), {1, 2})
        joined = keys.changes(**second, after=1)
        self.assertEqual(joined["epochs"], [{"epoch": 2, "commit": "add", "joined": [2], "welcome": "hello"}])
        self.assertNotIn("welcome", keys.changes(**first, after=1)["epochs"][0])
        self.assertEqual(keys.changes(**third, after=0)["epochs"], [])
        self.assertEqual(media.status(**first)["keys_revision"], joined["revision"])

        self.assertTrue(self.offer(third, 3))
        self.assertGreater(media.status(**first)["keys_revision"], joined["revision"])
        with patch("suite.meet.media_route.close_endpoint"):
            media.leave(**second)
        self.assertEqual(
            {item["sender_id"] for item in keys.changes(**first, after=2)["members"]},
            {1, 3},
        )
        with self.assertRaises(frappe.PermissionError):
            keys.changes(**second, after=0)
        self.assertFalse(self.offer(third, 2))
        self.assertTrue(keys.commit(**first, epoch=3, joined=[], commit="remove")["accepted"])
        self.assertTrue(keys.commit(**first, epoch=4, joined=[3], commit="add", welcome="hi")["accepted"])
        self.assertTrue(keys.commit(**first, epoch=5, joined=[], commit="update")["accepted"])
        self.assertEqual([item["epoch"] for item in keys.changes(**third, after=0)["epochs"]], [4, 5])
        self.assertTrue(keys.commit(**third, epoch=6, joined=[])["accepted"])
        self.assertEqual(self.keyed(first), {3})

    def test_encrypted_calls_refuse_plain_chat_and_polls_and_plain_calls_refuse_keys(self):
        guest = self.make_guest()
        frappe.set_user("Guest")
        sealed = "e2ee:4:" + "A" * 40
        for message in ("Hello", "e2ee:4:not base64", f"{sealed}\nHello"):
            with self.subTest(message=message), self.assertRaises(frappe.ValidationError):
                chat.send(**guest, message=message)
        chat.send(**guest, message=sealed)
        self.assertEqual(chat.history(**guest)["messages"][0]["message"], sealed)

        frappe.set_user(self.host)
        host = (self.room, self.call_id, self.host_connection)
        with self.assertRaises(frappe.ValidationError):
            activity.create_poll(*host, question=sealed, options=[sealed, "Plain"])
        activity.create_poll(*host, question=sealed, options=[sealed, sealed + "AAAA"])

        self.call["encrypted"] = False
        media_route.save(frappe.get_doc("Meet Room", self.room), self.call)
        frappe.db.commit()
        with self.assertRaises(frappe.PermissionError):
            keys.offer(*host, sender_id=9, key_package=uuid4().hex)
