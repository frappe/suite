from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase

from suite.meet import guest_access, media_recording, media_route
from suite.meet.api import activity, chat, media
from suite.meet.chat_history import History


class AlternateCallTestCase(IntegrationTestCase):
    def setUp(self):
        frappe.set_user("Administrator")
        self.addCleanup(frappe.set_user, "Administrator")
        prev_allow_guest = frappe.db.get_single_value("Meet Settings", "allow_guest")
        frappe.db.set_single_value("Meet Settings", "allow_guest", 1)
        frappe.clear_document_cache("Meet Settings", "Meet Settings")

        self.host = "alternate-chat-host@example.com"
        if not frappe.db.exists("User", self.host):
            frappe.get_doc(
                {
                    "doctype": "User",
                    "email": self.host,
                    "first_name": "Chat Host",
                    "send_welcome_email": 0,
                }
            ).insert(ignore_permissions=True)
        frappe.set_user(self.host)
        room = frappe.get_doc({"doctype": "Meet Room", "meeting_type": "open", "allow_guest": 1})
        room.insert(ignore_permissions=True)
        self.call_id = uuid4().hex
        self.room = room.name
        self.host_connection = uuid4().hex
        self.call = {
            "id": self.call_id,
            "state": "active",
            "session": "active-session",
            "connections": {self.host: {"connection": self.host_connection, "endpoint": uuid4().hex}},
        }
        media_route.save(room, self.call)
        history = History(self.call_id)
        media.chat_access(room, self.call, self.host, None)
        frappe.db.commit()

        def _cleanup_room():
            frappe.set_user("Administrator")
            frappe.db.rollback()
            if frappe.db.exists("Meet Room", self.room):
                frappe.delete_doc("Meet Room", self.room, force=True, ignore_permissions=True)
            frappe.db.set_single_value("Meet Settings", "allow_guest", prev_allow_guest)
            frappe.clear_document_cache("Meet Settings", "Meet Settings")
            frappe.db.commit()

        self.addCleanup(_cleanup_room)
        self.addCleanup(history.clear)

    def make_guest(self, *, admitted=True, connected=True):
        lease, proof = guest_access.create_lease(self.room, "Chat Guest", admitted=admitted)
        self.addCleanup(guest_access.ban, self.room, lease.guest_id)
        connection = uuid4().hex
        if connected:
            self.call["connections"][lease.guest_id] = {"connection": connection, "endpoint": uuid4().hex}
            room = frappe.get_doc("Meet Room", self.room)
            media_route.save(room, self.call)
            frappe.db.commit()
            if admitted:
                media.chat_access(room, self.call, lease.guest_id, lease)
        return {
            "meeting_id": self.room,
            "call_id": self.call_id,
            "connection_id": connection,
            "guest_id": lease.guest_id,
            "guest_session_token": proof,
        }


class TestAlternateCallChat(AlternateCallTestCase):
    def test_only_the_admitted_guest_connection_can_send_or_fetch_history(self):
        admitted = self.make_guest()
        pending = self.make_guest(admitted=False)
        disconnected = self.make_guest(connected=False)
        frappe.set_user("Guest")

        with patch("frappe.publish_realtime") as publish:
            sent = chat.send(**admitted, message="Hello")
            second = chat.send(**admitted, message="Reply", reply_to_id=sent["messageId"])
            snapshot = chat.history(**admitted)
        self.assertEqual([row["message"] for row in snapshot["messages"]], ["Hello", "Reply"])
        self.assertEqual(snapshot["messages"][1]["replyTo"]["fromName"], "Chat Guest")
        self.assertEqual(snapshot["messages"][1]["replyTo"]["message"], "Hello")
        self.assertEqual(publish.call_args.kwargs["room"], f"task_progress:{snapshot['channel']}")
        self.assertEqual(publish.call_args.args[1]["events"][0][1]["messageId"], second["messageId"])

        for denied in (
            pending,
            disconnected,
            {**admitted, "guest_session_token": "wrong"},
            {**admitted, "connection_id": uuid4().hex},
            {**admitted, "call_id": uuid4().hex},
        ):
            with self.subTest(denied_case=denied["guest_id"]):
                with self.assertRaises(frappe.PermissionError):
                    chat.send(**denied, message="Denied")
                with self.assertRaises(frappe.PermissionError):
                    chat.history(**denied)

    def test_muting_a_guest_reaches_them_at_once_and_stays_in_their_status(self):
        guest = self.make_guest()
        channel = media.status(self.room, self.call_id, self.host_connection)["chat"]["channel"]
        with patch("frappe.publish_realtime") as publish:
            media.control(self.room, self.call_id, self.host_connection, "mute", guest["guest_id"])
        publish.assert_called_once_with(
            "meet_chat",
            {
                "channel": channel,
                "revision": None,
                "events": [["participant:muted", {"participantId": media_route.subject(guest["guest_id"])}]],
            },
            room=f"task_progress:{channel}",
            after_commit=True,
        )
        self.assertIsNone(media.status(self.room, self.call_id, self.host_connection)["mute"])
        frappe.set_user("Guest")
        self.assertTrue(media.status(**guest)["mute"])

    def test_the_host_admits_everyone_waiting_in_one_request(self):
        waiting = [self.make_guest(admitted=False, connected=False) for _ in range(3)]
        media.control(self.room, self.call_id, self.host_connection, "admit_all")
        frappe.set_user("Guest")
        self.assertEqual({media.status(**guest)["status"] for guest in waiting}, {"approved"})

    def test_remove_and_ban_revoke_access_and_stop_publishing_to_the_old_room(self):
        removed = self.make_guest()
        banned = self.make_guest()
        other = self.make_guest()
        for action, target in (("remove", removed), ("ban", banned)):
            frappe.set_user("Guest")
            previous = chat.history(**target)["channel"]
            self.assertEqual(chat.history(**other)["channel"], previous)
            activity.hand(**target, raised=True)
            frappe.set_user(self.host)
            with (
                patch("suite.meet.media_route.close_endpoint"),
                patch("suite.meet.media_route.platform", return_value={"accepted": True}),
            ):
                media.control(self.room, self.call_id, self.host_connection, action, target["guest_id"])
            frappe.set_user("Guest")
            with self.assertRaises(frappe.PermissionError):
                chat.send(**target, message="Removed sender")
            with self.assertRaises(frappe.PermissionError):
                chat.history(**target)
            with self.assertRaises(frappe.PermissionError):
                activity.hand(**target, raised=True)
            with self.assertRaises(frappe.PermissionError):
                activity.react(**target, emoji="🎉")
            with self.assertRaises(frappe.PermissionError):
                activity.vote(**target, poll_id="poll", option_id="option")
            self.assertNotIn(media_route.subject(target["guest_id"]), chat.history(**other)["hands"])
            current = media.status(**other)["chat"]["channel"]
            self.assertNotEqual(current, previous)
            with patch("frappe.publish_realtime") as publish:
                chat.send(**other, message=f"Sent after {action}")
            self.assertEqual(
                [entry.kwargs["room"] for entry in publish.call_args_list], [f"task_progress:{current}"]
            )

    def test_departed_guest_cannot_use_old_connection_and_rejoin_preserves_history(self):
        guest = self.make_guest()
        other = self.make_guest()
        frappe.set_user("Guest")
        original = chat.history(**guest)["channel"]
        sent = chat.send(**guest, message="Before leaving")
        with patch("suite.meet.media_route.close_endpoint"):
            media.leave(**guest)
        with self.assertRaises(frappe.PermissionError):
            chat.history(**guest)
        self.assertNotEqual(chat.history(**other)["channel"], original)

        frappe.set_user(self.host)
        replacement = uuid4().hex
        room = frappe.get_doc("Meet Room", self.room)
        call = media_route.load(room)
        call["connections"][guest["guest_id"]] = {"connection": replacement, "endpoint": uuid4().hex}
        media_route.save(room, call)
        frappe.set_user("Guest")
        snapshot = chat.history(**{**guest, "connection_id": replacement})
        self.assertEqual([message["messageId"] for message in snapshot["messages"]], [sent["messageId"]])

    def test_expired_guest_channels_and_disabled_guest_access_stop_receiving(self):
        guest = self.make_guest()
        frappe.set_user("Guest")
        previous = chat.history(**guest)["channel"]
        lease = guest_access.get_guest(guest["guest_id"])

        frappe.set_user(self.host)
        with patch("suite.meet.chat_history.time", return_value=lease.expires_at):
            with patch("frappe.publish_realtime") as publish:
                chat.send(self.room, self.call_id, self.host_connection, message="After expiry")
            room = publish.call_args.kwargs["room"]
        self.assertNotEqual(room, f"task_progress:{previous}")

        frappe.set_user("Guest")
        current = chat.history(**guest)["channel"]
        frappe.set_user(self.host)
        frappe.db.set_value("Meet Room", self.room, "allow_guest", 0)
        frappe.db.commit()
        with patch("frappe.publish_realtime") as publish:
            chat.send(self.room, self.call_id, self.host_connection, message="Guests disabled")
        self.assertNotEqual(publish.call_args.kwargs["room"], f"task_progress:{current}")
        frappe.set_user("Guest")
        with self.assertRaises(frappe.PermissionError):
            chat.history(**guest)

    def test_host_only_chat_blocks_guest_sends_and_new_reactions_but_allows_removal(self):
        guest = self.make_guest()
        sent = chat.send(self.room, self.call_id, self.host_connection, message="Host message")
        mid = sent["messageId"]
        frappe.set_user("Guest")
        chat.react(**guest, message_id=mid, emoji="❤️", active=True)
        with self.assertRaises(frappe.PermissionError):
            chat.pin(**guest, message_id=mid, action="pin")

        with self.assertRaises(frappe.PermissionError):
            chat.edit(**guest, message_id=mid, message="Forged")
        own = chat.send(**guest, message="Guest message")
        frappe.set_user(self.host)
        with patch("frappe.publish_realtime") as publish:
            frappe.get_doc("Meet Room", self.room).update_settings(host_only_chat=1)
        frappe.db.commit()
        self.assertIn(["chat:restriction_updated", {"enabled": True}], publish.call_args.args[1]["events"])
        self.assertTrue(publish.call_args.kwargs["after_commit"])
        chat.send(self.room, self.call_id, self.host_connection, message="Host can still send")
        chat.pin(self.room, self.call_id, self.host_connection, message_id=mid, action="pin")
        with patch("frappe.publish_realtime") as publish:
            chat.edit(self.room, self.call_id, self.host_connection, mid, "Corrected")
        self.assertEqual(publish.call_args.args[1]["events"], [["chat:edited", {"messageId": mid}]])
        frappe.set_user("Guest")
        with self.assertRaises(frappe.PermissionError):
            chat.edit(**guest, message_id=own["messageId"], message="Blocked")
        with self.assertRaisesRegex(frappe.PermissionError, "can send messages right now"):
            chat.send(**guest, message="Blocked")
        with self.assertRaisesRegex(frappe.PermissionError, "can add reactions right now"):
            chat.react(**guest, message_id=mid, emoji="👍", active=True)
        chat.react(**guest, message_id=mid, emoji="❤️", active=False)
        snapshot = chat.history(**guest)
        self.assertTrue(snapshot["hostOnlyChat"])
        self.assertEqual(snapshot["reactions"], [])
        self.assertEqual(snapshot["pinned"]["message"], "Corrected")
        self.assertEqual(snapshot["messages"][0]["message"], "Corrected")
        self.assertTrue(snapshot["messages"][0]["edited"])
        self.assertEqual(snapshot["messages"][0]["timestamp"], sent["timestamp"])
        self.assertEqual(len(snapshot["messages"]), 3)

    def test_a_message_sent_again_under_its_client_id_is_kept_once(self):
        guest = self.make_guest()
        frappe.set_user("Guest")
        first, again = (chat.send(**guest, message="Hello", client_id="one-send") for _attempt in range(2))
        self.assertEqual(first["messageId"], again["messageId"])
        self.assertEqual(len(chat.history(**guest)["messages"]), 1)

    def test_stock_utf8_size_whitespace_and_burst_rules(self):
        guest = self.make_guest()
        frappe.set_user("Guest")

        sent = chat.send(**guest, message="😀" * 8192, client_id="local-client")
        self.assertRegex(sent["timestamp"], r"^.+\.\d{3}Z$")
        self.assertEqual(chat.history(**guest)["messages"][0]["clientId"], "local-client")
        with self.assertRaisesRegex(frappe.ValidationError, "too long"):
            chat.send(**guest, message="😀" * 8193)
        with self.assertRaisesRegex(frappe.ValidationError, "Invalid chat message"):
            chat.send(**guest, message=" \ufeff\u00a0")
        chat.send(**guest, message="\u0085")

        for _ in range(25):
            chat.send(**guest, message="  Preserved spaces  ")
        snapshot = chat.history(**guest)
        self.assertEqual(len(snapshot["messages"]), 27)
        self.assertEqual(snapshot["messages"][-1]["message"], "  Preserved spaces  ")

    def test_first_join_hides_old_history_except_pin_and_rejoin_keeps_visible_history(self):
        host = (self.room, self.call_id, self.host_connection)
        earlier = chat.send(*host, message="Earlier")["messageId"]
        pinned = chat.send(*host, message="Pinned before join")["messageId"]
        chat.pin(*host, message_id=pinned, action="pin")
        chat.react(*host, message_id=pinned, emoji="👍", active=True)
        guest = self.make_guest()
        frappe.set_user("Guest")

        initial = chat.history(**guest)
        self.assertEqual(initial["messages"], [])
        self.assertEqual(initial["pinned"]["messageId"], pinned)
        self.assertTrue(initial["pinnedRetained"])
        self.assertEqual(initial["reactions"][0]["messageId"], pinned)
        with self.assertRaisesRegex(frappe.ValidationError, "no longer available to reply to"):
            chat.send(**guest, message="Guess a message ID", reply_to_id=earlier)
        reply = chat.send(**guest, message="Reply to the pin", reply_to_id=pinned)

        frappe.set_user(self.host)
        replacement = uuid4().hex
        self.call["connections"][guest["guest_id"]]["connection"] = replacement
        media_route.save(frappe.get_doc("Meet Room", self.room), self.call)

        frappe.set_user("Guest")
        snapshot = chat.history(**{**guest, "connection_id": replacement})
        self.assertEqual([message["messageId"] for message in snapshot["messages"]], [reply["messageId"]])
        self.assertEqual(
            snapshot["messages"][0]["replyTo"],
            {"messageId": pinned, "fromName": "Chat Host", "message": "Pinned before join"},
        )

    def test_existing_connected_participants_keep_history_created_before_the_upgrade(self):
        original_guest = self.make_guest()
        sent = chat.send(self.room, self.call_id, self.host_connection, message="Existing history")
        state = History(self.call_id).state
        frappe.cache.hdel(
            state, "next_index", f"first_visible:{media_route.subject(original_guest['guest_id'])}"
        )

        room = frappe.get_doc("Meet Room", self.room)
        media.chat_history_for(room, self.call, None)
        new_guest = self.make_guest()

        frappe.set_user("Guest")
        self.assertEqual(chat.history(**original_guest)["messages"][0]["messageId"], sent["messageId"])
        self.assertEqual(chat.history(**new_guest)["messages"], [])

    def test_message_reactions_are_idempotent_and_limited_to_32_distinct_emojis(self):
        guest = self.make_guest()
        second_guest = self.make_guest()
        host = (self.room, self.call_id, self.host_connection)
        mid = chat.send(*host, message="React to this")["messageId"]
        frappe.set_user("Guest")
        for emoji in ("text", " 👍 ", "👍👍", "👍" + "\u200d👍" * 11):
            with (
                self.subTest(emoji=emoji),
                self.assertRaisesRegex(frappe.ValidationError, "Invalid chat reaction"),
            ):
                chat.react(**guest, message_id=mid, emoji=emoji, active=True)

        for codepoint in range(0x1F600, 0x1F620):
            chat.react(**guest, message_id=mid, emoji=chr(codepoint), active=True)
        with self.assertRaisesRegex(frappe.ValidationError, "limit for different reactions"):
            chat.react(**guest, message_id=mid, emoji="👍", active=True)
        chat.react(**guest, message_id=mid, emoji="😀", active=True)
        chat.react(**second_guest, message_id=mid, emoji="😀", active=True)
        chat.react(**guest, message_id=mid, emoji="😀", active=False)
        first = chat.history(**guest)["reactions"][0]["reactions"][0]
        self.assertEqual(first, {"emoji": "😀", "userIds": [media_route.subject(second_guest["guest_id"])]})
        chat.react(**second_guest, message_id=mid, emoji="😀", active=False)
        chat.react(**guest, message_id=mid, emoji="👍", active=True)
        self.assertEqual(len(chat.history(**guest)["reactions"][0]["reactions"]), 32)

    def test_ring_evicts_oldest_and_its_reactions_but_preserves_pin(self):
        guest = self.make_guest()
        with patch("frappe.publish_realtime") as publish:
            first = chat.send(self.room, self.call_id, self.host_connection, message="First")
            mid = first["messageId"]
            chat.pin(self.room, self.call_id, self.host_connection, message_id=mid, action="pin")
            frappe.set_user("Guest")
            chat.react(**guest, message_id=mid, emoji="👍", active=True)
            for index in range(200):
                chat.send(**guest, message=f"Retained {index}")
            self.assertEqual(
                publish.call_args.args[1]["events"][0], ["chat:message_evicted", {"messageId": mid}]
            )

        snapshot = chat.history(**guest)
        self.assertEqual(len(snapshot["messages"]), 200)
        self.assertEqual(snapshot["messages"][0]["message"], "Retained 0")
        self.assertEqual(snapshot["reactions"], [])
        self.assertEqual(snapshot["pinned"]["message"], "First")
        self.assertFalse(snapshot["pinnedRetained"])
        self.assertEqual(snapshot["pinnedId"], mid)
        with self.assertRaisesRegex(frappe.ValidationError, "no longer available"):
            chat.react(**guest, message_id=mid, emoji="👍", active=False)
        chat.send(**guest, message="Reply to evicted pin", reply_to_id=mid)
        self.assertEqual(chat.history(**guest)["messages"][-1]["replyTo"]["message"], "First")
        frappe.set_user(self.host)
        host = (self.room, self.call_id, self.host_connection)
        chat.pin(*host, message_id="different", action="unpin")
        self.assertEqual(chat.history(*host)["pinnedId"], mid)
        chat.pin(*host, message_id=mid, action="unpin")
        self.assertIsNone(chat.history(*host)["pinnedId"])
        with self.assertRaisesRegex(frappe.ValidationError, "no longer available to pin"):
            chat.pin(*host, message_id=mid, action="pin")

    def test_in_call_reactions_accept_nonempty_text_without_a_burst_limit(self):
        guest = self.make_guest()
        pending = self.make_guest(admitted=False)
        frappe.set_user("Guest")
        initial = chat.history(**guest)
        with self.assertRaises(frappe.PermissionError):
            activity.react(**pending, emoji="🎉")
        with patch("frappe.publish_realtime") as publish:
            activity.react(**guest, emoji="")
            for _ in range(25):
                activity.react(**guest, emoji="wave")
        self.assertEqual(publish.call_count, 25)
        packet = publish.call_args.args[1]
        self.assertEqual(packet["channel"], initial["channel"])
        self.assertIsNone(packet["revision"])
        event, payload = packet["events"][0]
        self.assertEqual(event, "reaction:message")
        self.assertEqual(
            {key: value for key, value in payload.items() if key != "timestamp"},
            {
                "roomId": self.room,
                "reaction": "wave",
                "fromUser": media_route.subject(guest["guest_id"]),
                "fromName": "Chat Guest",
            },
        )
        self.assertRegex(payload["timestamp"], r"^\d{4}-.*\.\d{3}Z$")
        self.assertEqual(chat.history(**guest), initial)

    def test_hand_round_trip_and_explicit_departure(self):
        guest = self.make_guest()
        other = self.make_guest()
        participant = media_route.subject(guest["guest_id"])
        frappe.set_user("Guest")
        with patch("frappe.publish_realtime") as publish:
            for raised in (True, True, False, False):
                activity.hand(**guest, raised=raised)
        events = [call.args[1]["events"][0] for call in publish.call_args_list]
        self.assertEqual(
            [(event, payload["participantId"], payload["raised"]) for event, payload in events],
            [("hand_raised", participant, raised) for raised in (True, True, False, False)],
        )
        self.assertRegex(events[-1][1]["timestamp"], r"^\d{4}-.*\.\d{3}Z$")
        activity.hand(**guest, raised=True)
        self.assertIn(participant, chat.history(**other)["hands"])
        with patch("suite.meet.media_route.close_endpoint"):
            media.leave(**guest)
        self.assertEqual(chat.history(**other)["hands"], {})

    def test_final_departure_keeps_polls_during_stock_reconnect_grace(self):
        host = (self.room, self.call_id, self.host_connection)
        poll = activity.create_poll(*host, question="Still here?", options=["Yes", "No"])
        activity.vote(*host, poll_id=poll["pollId"], option_id=poll["options"][0]["id"])
        activity.hand(*host, raised=True)
        with (
            patch("suite.meet.media_route.time.time", return_value=100),
            patch("suite.meet.media_route.close_endpoint"),
        ):
            media.leave(*host)

        room = frappe.get_doc("Meet Room", self.room)
        call = media_route.load(room)
        self.assertEqual(call["state"], "active")
        self.assertEqual(call["connections"], {})
        self.assertEqual(History(self.call_id).hands(), {})
        snapshot = History(self.call_id).snapshot(False, participant=media_route.subject(self.host))
        self.assertTrue(snapshot["polls"][0]["hasVoted"])
        with (
            patch("suite.meet.media_route.time.time", return_value=159),
            patch("suite.meet.media_route.platform") as platform,
        ):
            self.assertEqual(media_route.open_call(room, self.call_id)["id"], self.call_id)
            platform.assert_not_called()

        with (
            patch("suite.meet.media_route.time.time", return_value=160),
            patch("suite.meet.media_route.end_call"),
            patch("suite.meet.media_route.platform", return_value={"status": "ending"}),
            patch("suite.meet.media_route.check_session"),
        ):
            self.assertIsNone(media_route.open_call(room, self.call_id))
        call = media_route.load(room)
        self.assertEqual(call["state"], "ending")

        with (
            patch("suite.meet.media_route.end_call") as end,
            patch("suite.meet.media_route.platform", return_value={"status": "ended"}),
            patch("suite.meet.media_route.check_session"),
        ):
            self.assertTrue(media_route.release_retired_call(room, call))
            end.assert_called_once_with(call)
        self.assertFalse(frappe.cache.exists(History(self.call_id).state))
        self.assertIsNone(media_route.load(room))

    def test_turning_on_encryption_ends_the_running_call_once(self):
        frappe.set_user(self.host)
        room = frappe.get_doc("Meet Room", self.room)
        with (
            patch.object(frappe.db, "commit"),
            patch.object(type(room), "recording_policy_lock"),
            patch("suite.meet.media_route.end_call") as end,
        ):
            room.enable_e2ee()
            self.assertEqual(
                media.status(self.room, self.call_id, self.host_connection),
                {"status": "ended", "next_call_encrypted": True},
            )
            media_route.save(room, {**self.call, "encrypted": True})
            room.enable_e2ee()
            end.assert_called_once()

    def test_a_closed_page_frees_its_place_and_an_open_page_takes_it_back(self):
        guest = self.make_guest()["guest_id"]

        def report(kind, user):
            event = {"type": f"participant_{kind}", "room": self.room, "subject": media_route.subject(user)}
            with patch("suite.meet.media_recording._verified_event", return_value=event):
                media_recording.receive(b"", None)
            return media_route.load(frappe.get_doc("Meet Room", self.room))

        self.assertEqual(media_route.present(report("left", guest)), [self.host])
        self.assertEqual(media_route.present(report("joined", guest)), [self.host, guest])
        report("left", guest)
        with patch("suite.meet.media_route.time.time", return_value=100):
            self.assertEqual(report("left", self.host)["empty_until"], 160)

        self.assertEqual(media.status(self.room, self.call_id, self.host_connection)["status"], "joined")
        call = report("left", guest)
        self.assertEqual(media_route.present(call), [self.host])
        self.assertNotIn("empty_until", call)

    def test_poll_limits_keep_question_whitespace_and_trim_options(self):
        host = (self.room, self.call_id, self.host_connection)
        with self.assertRaisesRegex(frappe.ValidationError, "No polls in this room"):
            activity.vote(*host, poll_id="missing", option_id="missing")
        for question in ("\ufeff", "🎉" * 251):
            with self.assertRaisesRegex(frappe.ValidationError, "between 1 and 500"):
                activity.create_poll(*host, question=question, options=["A", "B"])
        for options in (["A"], ["A"] * 11):
            with self.assertRaisesRegex(frappe.ValidationError, "between 2 and 10"):
                activity.create_poll(*host, question="Question", options=options)
        for option in ("\ufeff", "🎉" * 101):
            with self.assertRaisesRegex(frappe.ValidationError, "between 1 and 200"):
                activity.create_poll(*host, question="Question", options=["A", option])

        question = " " + "🎉" * 249 + " "
        poll = activity.create_poll(*host, question=question, options=["\ufeffA ", "B"])
        self.assertEqual(poll["question"], question)
        self.assertEqual(poll["options"][0]["text"], "A")
        self.assertRegex(poll["createdAt"], r"^\d{4}-.*\.\d{3}Z$")
        with self.assertRaisesRegex(frappe.ValidationError, "Poll not found"):
            activity.vote(*host, poll_id="missing", option_id="missing")
        with self.assertRaisesRegex(frappe.ValidationError, "Invalid option"):
            activity.vote(*host, poll_id=poll["pollId"], option_id="missing")
        for _ in range(9):
            activity.create_poll(*host, question="Question", options=["A"] * 10)
        with self.assertRaisesRegex(frappe.ValidationError, "up to 10 active polls"):
            activity.create_poll(*host, question="Question", options=["A", "B"])

    def test_moderators_can_lower_hands_and_removal_revokes_the_previous_channel(self):
        guest = self.make_guest()
        other = self.make_guest()
        participant = media_route.subject(guest["guest_id"])
        frappe.set_user("Guest")
        activity.hand(**guest, raised=True)
        initial = chat.history(**other)
        self.assertIn(participant, initial["hands"])
        with self.assertRaises(frappe.PermissionError):
            activity.hand(**other, raised=False, target=participant)

        frappe.set_user(self.host)
        host = (self.room, self.call_id, self.host_connection)
        with self.assertRaises(frappe.PermissionError):
            activity.hand(*host, raised=True, target=participant)
        activity.hand(*host, raised=False, target=participant)
        self.assertEqual(chat.history(*host)["hands"], {})
        with self.assertRaisesRegex(frappe.ValidationError, "does not have a raised hand"):
            activity.hand(*host, raised=False, target=participant)
        with self.assertRaisesRegex(frappe.ValidationError, "Target participant not found"):
            activity.hand(*host, raised=False, target="missing")

        frappe.set_user("Guest")
        activity.hand(**guest, raised=True)
        frappe.set_user(self.host)
        with patch("suite.meet.media_route.close_endpoint"):
            media.control(*host, "remove", guest["guest_id"])
        frappe.set_user("Guest")
        with self.assertRaises(frappe.PermissionError):
            activity.hand(**guest, raised=True)
        with self.assertRaises(frappe.PermissionError):
            activity.react(**guest, emoji="🎉")
        rotated = chat.history(**other)
        self.assertNotEqual(rotated["channel"], initial["channel"])
        self.assertEqual(rotated["hands"], {})

    def test_polls_enforce_stock_roles_and_persist_one_vote_across_connections(self):
        guest = self.make_guest()
        host = (self.room, self.call_id, self.host_connection)
        member = "alternate-poll-member@example.com"
        if not frappe.db.exists("User", member):
            frappe.get_doc(
                {
                    "doctype": "User",
                    "email": member,
                    "first_name": "Poll Member",
                    "send_welcome_email": 0,
                }
            ).insert(ignore_permissions=True)
        room = frappe.get_doc("Meet Room", self.room)
        room.add_user_to_table("members", member)
        room.allow_controlled_update("members")
        room.save(ignore_permissions=True)
        member_connection = uuid4().hex
        self.call["connections"][member] = {"connection": member_connection, "endpoint": uuid4().hex}
        media_route.save(room, self.call)
        frappe.db.commit()
        member_args = (self.room, self.call_id, member_connection)

        poll = activity.create_poll(*host, question="Where?", options=["Here", "There"])
        poll_id = poll["pollId"]
        option_id = poll["options"][0]["id"]
        frappe.set_user("Guest")
        with self.assertRaises(frappe.PermissionError):
            activity.create_poll(**guest, question="Blocked?", options=["Yes", "No"])
        with self.assertRaises(frappe.PermissionError):
            activity.vote(**guest, poll_id=poll_id, option_id=option_id)

        frappe.set_user(member)
        with self.assertRaisesRegex(frappe.PermissionError, "Only hosts can create polls"):
            activity.create_poll(*member_args, question="Blocked?", options=["Yes", "No"])
        message_id = chat.send(*member_args, message="A member can send")["messageId"]
        with self.assertRaises(frappe.PermissionError):
            chat.pin(*member_args, message_id=message_id, action="pin")
        with patch("frappe.publish_realtime") as publish:
            activity.vote(*member_args, poll_id=poll_id, option_id=option_id)
        event, update = publish.call_args.args[1]["events"][0]
        self.assertEqual(event, "poll:update")
        self.assertEqual(
            set(update),
            {"pollId", "createdBy", "createdByName", "question", "options", "isActive", "createdAt"},
        )
        self.assertEqual([option["votes"] for option in update["options"]], [1, 0])
        activity.hand(*member_args, raised=True)
        initial = chat.history(*member_args)
        self.assertTrue(initial["polls"][0]["hasVoted"])
        self.assertEqual(initial["polls"][0]["options"][0]["votes"], 1)
        self.assertNotIn("voters", initial["polls"][0])

        frappe.set_user(self.host)
        self.assertFalse(chat.history(*host)["polls"][0]["hasVoted"])
        replacement = uuid4().hex
        self.call["connections"][member]["connection"] = replacement
        media_route.save(frappe.get_doc("Meet Room", self.room), self.call)
        frappe.db.commit()
        History(self.call_id).rotate()
        frappe.set_user(member)
        rejoined = (self.room, self.call_id, replacement)
        snapshot = chat.history(*rejoined)
        self.assertNotEqual(snapshot["channel"], initial["channel"])
        self.assertEqual(snapshot["hands"], initial["hands"])
        self.assertEqual(snapshot["polls"], initial["polls"])
        with self.assertRaisesRegex(frappe.ValidationError, "already voted"):
            activity.vote(*rejoined, poll_id=poll_id, option_id=poll["options"][1]["id"])

        frappe.set_user(self.host)
        activity.vote(*host, poll_id=poll_id, option_id=poll["options"][1]["id"])
        late = self.make_guest()
        frappe.set_user("Guest")
        late_poll = chat.history(**late)["polls"][0]
        self.assertFalse(late_poll["hasVoted"])
        self.assertEqual([option["votes"] for option in late_poll["options"]], [1, 1])
        frappe.set_user(self.host)

        room = frappe.get_doc("Meet Room", self.room)
        room.promote_to_cohost(member)
        frappe.db.commit()
        activity.hand(*host, raised=True)
        frappe.set_user(member)
        with self.assertRaises(frappe.PermissionError):
            activity.hand(*rejoined, raised=False, target=media_route.subject(self.host))
        frappe.set_user("Guest")
        activity.hand(**guest, raised=True)
        frappe.set_user(member)
        activity.hand(*rejoined, raised=False, target=media_route.subject(guest["guest_id"]))
        self.assertNotIn(media_route.subject(guest["guest_id"]), chat.history(*rejoined)["hands"])
        chat.pin(*rejoined, message_id=message_id, action="pin")
        self.assertEqual(chat.history(*rejoined)["pinnedId"], message_id)
        cohost_poll = activity.create_poll(*rejoined, question="Next?", options=["Yes", "No"])
        self.assertEqual(chat.history(*rejoined)["polls"][1]["pollId"], cohost_poll["pollId"])

        frappe.set_user(self.host)
        self.assertGreater(frappe.cache.ttl(History(self.call_id).state), 0)
        room = frappe.get_doc("Meet Room", self.room)
        with patch.object(frappe.db, "commit"), patch("suite.meet.media_route.end_call"):
            media.finish_call(room, self.call)
        self.assertFalse(frappe.cache.exists(History(self.call_id).state))
        with self.assertRaises(frappe.PermissionError):
            chat.history(*host)
