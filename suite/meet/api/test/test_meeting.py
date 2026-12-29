# Copyright (c) 2026, Frappe and contributors
# For license information, please see license.txt

import time
from contextlib import suppress
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.client import delete as delete_document
from frappe.tests import IntegrationTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.meet import guest_access
from suite.meet.api.media import enter, route
from suite.meet.api.meeting import (
    complete_guest_join,
    get_public_meeting_preview,
    guest_join_identity,
    validate_guest_session,
)
from suite.meet.api.schedule import create_meet_link, create_scheduled_meeting
from suite.meet.api.test_helpers import clear_rate_limits
from suite.meet.doctype.meet_room.meet_room import MeetRoom
from suite.meet.http.routes import room_preview
from suite.meet.patches import fit_rate_limits_to_an_office
from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit


def join_as_guest(room, name, guest_id=None, proof=None) -> dict:
    lease = guest_join_identity(room, name, guest_id, proof)
    lease, proof = complete_guest_join(frappe.get_doc("Meet Room", room), name, lease, proof)
    return {"guest_id": lease.guest_id, "guest_name": lease.guest_name, "guest_session_token": proof}


def authorize(room, guest_id, proof=None):
    return guest_access.authorize(room, guest_id, proof, statuses={"admitted"})


class IntegrationTestMeetingApi(IntegrationTestCase):
    def setUp(self):
        frappe.db.set_single_value("Meet Settings", "allow_guest", 1)
        frappe.clear_cache(doctype="Meet Settings")
        clear_rate_limits()
        self.addCleanup(clear_rate_limits)

        self.host_email = "host-meet@example.com"
        self.member_email = "member-meet@example.com"
        self.outsider_email = "outsider-meet@example.com"

        for email, first_name in (
            (self.host_email, "Host"),
            (self.member_email, "Member"),
            (self.outsider_email, "Outsider"),
        ):
            self._ensure_user(email, first_name)

        self.meeting = self._create_meeting(self.host_email, meeting_type="restricted")

    def test_the_creator_joins_their_room_in_the_same_write(self):
        name = self._create_meeting(self.host_email, meeting_type="restricted").name

        members = frappe.get_all(
            "Meet Room User", filters={"parent": name, "parentfield": "members"}, pluck="user"
        )
        self.assertEqual(members, [self.host_email])
        creation, modified = frappe.db.get_value("Meet Room", name, ["creation", "modified"])
        self.assertEqual(modified, creation)

    def test_only_host_and_cohost_can_read_meeting_document(self):
        self.meeting.add_user_to_table("members", self.member_email, save=True, ignore_permissions=True)
        self.meeting.add_user_to_table("co_hosts", self.outsider_email, save=True, ignore_permissions=True)

        frappe.set_user(self.member_email)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc("Meet Room", self.meeting.name).check_permission("read")

        for user in (self.host_email, self.outsider_email):
            frappe.set_user(user)
            frappe.get_doc("Meet Room", self.meeting.name).check_permission("read")

    def test_non_member_gets_guest_enabled_preview_title_without_read_access(self):
        self.meeting.title = "Quarterly planning"
        self.meeting.allow_controlled_update("title")
        self.meeting.save(ignore_permissions=True)

        frappe.set_user(self.outsider_email)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc("Meet Room", self.meeting.name).check_permission("read")

        self.assertEqual(get_public_meeting_preview(self.meeting.name)["title"], "Quarterly planning")

    def test_private_preview_title_requires_participation(self):
        self.meeting.title = "Confidential planning"
        self.meeting.allow_controlled_update("title")
        self.meeting.save(ignore_permissions=True)
        self.meeting.db_set("allow_guest", 0)

        for user in ("Guest", self.outsider_email):
            with self.subTest(user=user):
                frappe.set_user(user)
                with self.assertRaises(frappe.PermissionError):
                    get_public_meeting_preview(self.meeting.name)
                self.assertEqual(room_preview(self.meeting.name), {"title": ""})

        self.meeting.add_user_to_table("members", self.member_email, save=True, ignore_permissions=True)
        frappe.set_user(self.member_email)
        self.assertEqual(
            get_public_meeting_preview(self.meeting.name)["title"],
            "Confidential planning",
        )
        self.assertEqual(room_preview(self.meeting.name), {"title": "Confidential planning"})

    def test_room_preview_shares_the_legacy_per_ip_rate_limit(self):
        method = "suite.meet.api.meeting.get_public_meeting_preview"
        frappe.db.delete("Rate Limit", {"method_path": method})
        create_rate_limit(method_path=method, limit=2, seconds=60, ignore_in_developer_mode=False)
        self.addCleanup(frappe.cache.hdel, "rate_limits", method)

        ip = frappe.generate_hash(length=12)
        request = Request(EnvironBuilder(path="/api/suite/meet/rooms/preview", method="GET").get_environ())
        frappe.set_user("Guest")
        self.addCleanup(setattr, frappe.local, "request_ip", getattr(frappe.local, "request_ip", None))
        frappe.local.request_ip = ip
        with (
            patch.object(frappe.local, "request", request, create=True),
            patch.object(frappe.local, "form_dict", frappe._dict()),
        ):
            room_preview(self.meeting.name)
            get_public_meeting_preview(self.meeting.name)
            with self.assertRaises(frappe.RateLimitExceededError):
                room_preview(self.meeting.name)

    def test_meeting_list_only_contains_hosted_or_cohosted_meetings(self):
        self.meeting.add_user_to_table("co_hosts", self.member_email, save=True, ignore_permissions=True)

        frappe.set_user(self.member_email)
        self.assertIn(
            self.meeting.name,
            frappe.get_list("Meet Room", pluck="name"),
        )

        frappe.set_user(self.outsider_email)
        self.assertNotIn(
            self.meeting.name,
            frappe.get_list("Meet Room", pluck="name"),
        )

    def test_only_host_can_delete_meeting_through_frappe_api(self):
        frappe.set_user(self.outsider_email)
        with self.assertRaises(frappe.PermissionError):
            delete_document("Meet Room", self.meeting.name)

        self.assertTrue(frappe.db.exists("Meet Room", self.meeting.name))

        frappe.set_user(self.host_email)
        delete_document("Meet Room", self.meeting.name)

        self.assertFalse(frappe.db.exists("Meet Room", self.meeting.name))

    def test_approved_guest_session_cannot_cross_meet_rooms(self):
        lease, session_token = guest_access.create_lease(self.meeting.name, "Room A Guest", admitted=True)
        other_room = self._create_meeting(self.host_email, meeting_type="restricted")
        frappe.set_user("Guest")

        with self.assertRaises(frappe.PermissionError):
            authorize(other_room.name, lease.guest_id, session_token)

    def test_public_guest_id_cannot_resume_or_be_authorized(self):
        frappe.set_user("Guest")
        first = join_as_guest(self.meeting.name, "Private Guest")

        public_id_join = join_as_guest(
            self.meeting.name,
            "Private Guest",
            guest_id=first["guest_id"],
        )

        self.assertNotEqual(public_id_join["guest_id"], first["guest_id"])
        with self.assertRaises(frappe.PermissionError):
            authorize(self.meeting.name, first["guest_id"])

    def test_guests_join_with_names_from_any_script_but_not_with_markup_or_blank_names(self):
        for name in (
            "Rahul Sharma",
            "A. K. Sharma",
            "José Núñez",
            "Jose\u0301",
            "राहुल शर्मा",
            "O\u2019Brien",
            "Priya (Accounts)",
            "ශ\u200dරී",
            "李雷",
        ):
            with self.subTest(accepted=name):
                guest_id = join_as_guest(self.meeting.name, name)["guest_id"]
                self.assertEqual(guest_access.get_guest(guest_id).guest_name, name)

        for name in ("<b>Ada</b>", "Ada: Bob", "Ada\u202eBob", "\u200d\u200d", "..."):
            with self.subTest(refused=name), self.assertRaises(frappe.ValidationError):
                join_as_guest(self.meeting.name, name)

    def test_guest_proof_resumes_same_room_principal(self):
        frappe.set_user("Guest")
        first = join_as_guest(self.meeting.name, "Stable Guest")

        resumed = join_as_guest(
            self.meeting.name,
            "Changed Name",
            first["guest_id"],
            first["guest_session_token"],
        )

        self.assertEqual(resumed["guest_id"], first["guest_id"])
        self.assertEqual(resumed["guest_name"], "Stable Guest")

    def test_wrong_guest_proof_is_refused(self):
        self.meeting.db_set("meeting_type", "open")
        frappe.set_user("Guest")
        joined = join_as_guest(self.meeting.name, "Proof Guest")

        with self.assertRaises(frappe.PermissionError):
            authorize(
                self.meeting.name,
                joined["guest_id"],
                "wrong-private-proof",
            )

    def test_pending_guest_expires_after_thirty_minutes_and_leaves_listing(self):
        now = int(time.time())
        frappe.set_user("Guest")
        with patch("suite.meet.guest_access.time.time", return_value=now):
            waiting = join_as_guest(self.meeting.name, "Pending Guest")

        frappe.set_user(self.host_email)
        with patch(
            "suite.meet.guest_access.time.time",
            return_value=now + guest_access.PENDING_TTL + 1,
        ):
            result = self.meeting.get_waiting_room_details()

        self.assertNotIn(
            waiting["guest_id"],
            [user["user_id"] for user in result["waiting_users"]],
        )

    def test_expired_pending_guest_can_reconcile_status_with_proof(self):
        now = int(time.time())
        frappe.set_user("Guest")
        with patch("suite.meet.guest_access.time.time", return_value=now):
            waiting = join_as_guest(self.meeting.name, "Expired Pending Guest")

        with patch(
            "suite.meet.guest_access.time.time",
            return_value=now + guest_access.PENDING_TTL + 1,
        ):
            result = validate_guest_session(
                self.meeting.name,
                waiting["guest_id"],
                waiting["guest_session_token"],
            )

        self.assertEqual(result, {"valid": False, "status": "expired"})
        self.assertGreater(frappe.cache.ttl(guest_access._guest_key(waiting["guest_id"])), 0)
        self.assertLessEqual(
            frappe.cache.ttl(guest_access._guest_key(waiting["guest_id"])),
            guest_access.TERMINAL_TTL,
        )

    def test_expiry_cleanup_does_not_delete_concurrently_admitted_lease(self):
        now = int(time.time())
        with patch("suite.meet.guest_access.time.time", return_value=now):
            pending, session_token = guest_access.create_lease(
                self.meeting.name,
                "Concurrent Guest",
                admitted=False,
            )
            admitted = guest_access.admit(self.meeting.name, pending.guest_id)

        with (
            patch(
                "suite.meet.guest_access.time.time",
                return_value=now + guest_access.PENDING_TTL + 1,
            ),
            patch("suite.meet.guest_access._read", side_effect=[pending, admitted]),
        ):
            authorized = guest_access.authorize(
                self.meeting.name,
                pending.guest_id,
                session_token,
                statuses={"admitted"},
            )

        self.assertEqual(authorized, admitted)
        self.assertIsNotNone(frappe.cache.get(guest_access._guest_key(pending.guest_id)))

    def test_duplicate_guest_admission_preserves_authorization_generation(self):
        pending, _session_token = guest_access.create_lease(
            self.meeting.name,
            "Idempotent Guest",
            admitted=False,
        )

        admitted = guest_access.admit(self.meeting.name, pending.guest_id)
        duplicate = guest_access.admit(self.meeting.name, pending.guest_id)

        self.assertEqual(duplicate, admitted)
        self.assertEqual(duplicate.generation, pending.generation + 1)

    def test_duplicate_terminal_guest_transitions_preserve_generation(self):
        for transition, status in (
            (guest_access.reject, "rejected"),
            (guest_access.ban, "banned"),
        ):
            with self.subTest(status=status):
                pending, _session_token = guest_access.create_lease(
                    self.meeting.name,
                    f"Idempotent {status}",
                    admitted=False,
                )

                terminal = transition(self.meeting.name, pending.guest_id)
                duplicate = transition(self.meeting.name, pending.guest_id)

                self.assertEqual(duplicate, terminal)
                self.assertEqual(duplicate.generation, pending.generation + 1)

    def test_guest_terminal_transitions_cannot_cross(self):
        rejected, _session_token = guest_access.create_lease(
            self.meeting.name,
            "Rejected Guest",
            admitted=False,
        )
        banned, _session_token = guest_access.create_lease(
            self.meeting.name,
            "Banned Guest",
            admitted=False,
        )
        guest_access.reject(self.meeting.name, rejected.guest_id)
        guest_access.ban(self.meeting.name, banned.guest_id)

        with self.assertRaises(guest_access.GuestAccessDenied):
            guest_access.ban(self.meeting.name, rejected.guest_id)
        with self.assertRaises(guest_access.GuestAccessDenied):
            guest_access.reject(self.meeting.name, banned.guest_id)

    def test_guest_proof_is_redacted_before_downstream_endpoint_errors(self):
        original_request = getattr(frappe.local, "request", None)
        original_form_dict = frappe.local.form_dict
        original_request_ip = getattr(frappe.local, "request_ip", None)
        self.addCleanup(setattr, frappe.local, "request", original_request)
        self.addCleanup(setattr, frappe.local, "form_dict", original_form_dict)
        self.addCleanup(setattr, frappe.local, "request_ip", original_request_ip)

        frappe.local.request_ip = "127.0.0.1"
        proof = "private-proof-that-must-not-reach-telemetry"
        endpoints = (
            (
                guest_join_identity,
                (self.meeting.name, "Telemetry Guest", "guest_telemetry", proof),
                "suite.meet.api.meeting.validate_guest_name",
            ),
            (
                validate_guest_session,
                (self.meeting.name, "guest_telemetry", proof),
                "suite.meet.api.meeting.guest_access.get_status",
            ),
        )

        for body_type in ("json", "form"):
            for endpoint, args, downstream in endpoints:
                with self.subTest(body_type=body_type, endpoint=endpoint.__name__):
                    builder_args = {
                        "json" if body_type == "json" else "data": {
                            "meeting_id": self.meeting.name,
                            "guest_session_token": proof,
                        }
                    }
                    request = Request(EnvironBuilder(method="POST", **builder_args).get_environ())
                    frappe.local.request = request
                    frappe.local.form_dict = frappe._dict(guest_session_token=proof)

                    def fail_after_redaction(*_args, **_kwargs):
                        context = request.json if request.is_json else request.form
                        self.assertEqual(
                            context["guest_session_token"],
                            "[REDACTED]",
                        )
                        self.assertNotIn(proof, str(context))
                        self.assertEqual(
                            frappe.form_dict.guest_session_token,
                            "[REDACTED]",
                        )
                        raise RuntimeError("downstream infrastructure failed")

                    with (
                        patch("suite.meet.api.meeting._require_trusted_realtime_request"),
                        patch(downstream, side_effect=fail_after_redaction),
                        self.assertRaisesRegex(
                            RuntimeError,
                            "downstream infrastructure failed",
                        ),
                    ):
                        endpoint(*args)

    def test_guest_status_validation_requires_realtime_secret_for_http_requests(self):
        frappe.set_user("Guest")
        waiting = join_as_guest(self.meeting.name, "Socket Auth Guest")
        previous_request = getattr(frappe.local, "request", None)
        self.addCleanup(setattr, frappe.local, "request", previous_request)

        with patch("frappe.realtime.get_socketio_secret", return_value="trusted-secret"):
            for provided_secret in (None, "wrong-secret"):
                headers = {"X-Frappe-Socket-Secret": provided_secret} if provided_secret else None
                frappe.local.request = Request(EnvironBuilder(method="POST", headers=headers).get_environ())
                with self.assertRaises(frappe.PermissionError):
                    validate_guest_session(
                        self.meeting.name,
                        waiting["guest_id"],
                        waiting["guest_session_token"],
                    )

            frappe.local.request = Request(
                EnvironBuilder(
                    method="POST",
                    headers={"X-Frappe-Socket-Secret": "trusted-secret"},
                ).get_environ()
            )
            self.assertEqual(
                validate_guest_session(
                    self.meeting.name,
                    waiting["guest_id"],
                    waiting["guest_session_token"],
                ),
                {"valid": True, "status": "pending"},
            )

    def test_guest_room_index_has_bounded_ttl_and_atomic_updates_reset_it(self):
        pending, _session_token = guest_access.create_lease(
            self.meeting.name,
            "Indexed Guest",
            admitted=False,
        )
        index_key = guest_access._room_key(self.meeting.name)

        self.assertGreater(frappe.cache.ttl(index_key), guest_access.LEASE_TTL)
        self.assertLessEqual(frappe.cache.ttl(index_key), guest_access.ROOM_INDEX_TTL)

        frappe.cache.expire(index_key, 1)
        guest_access.admit(self.meeting.name, pending.guest_id)

        self.assertGreater(frappe.cache.ttl(index_key), guest_access.LEASE_TTL)
        self.assertLessEqual(frappe.cache.ttl(index_key), guest_access.ROOM_INDEX_TTL)

    def test_a_large_office_joins_and_the_next_new_guest_is_refused(self):
        self._use_network("office")
        frappe.set_user("Guest")
        first, *_others = [join_as_guest(self.meeting.name, "Office Guest") for _ in range(200)]
        for refused in (
            lambda: join_as_guest(self.meeting.name, "One Too Many"),
            lambda: enter(self.meeting.name, uuid4().hex, guest_name="One Too Many"),
        ):
            with self.assertRaisesRegex(frappe.RateLimitExceededError, "from your network"):
                refused()

        returned = join_as_guest(
            self.meeting.name, "Office Guest", first["guest_id"], first["guest_session_token"]
        )
        self.assertEqual(returned["guest_id"], first["guest_id"])
        self._use_network("home")
        self.assertTrue(join_as_guest(self.meeting.name, "Home Guest")["guest_id"])

    def test_one_network_brings_a_limited_number_of_guests_to_the_site(self):
        self._use_network("busy")
        for meeting, allowed in (("first", 200), ("second", 200), ("third", 100)):
            for _ in range(allowed):
                guest_access.limit_new_guest(meeting)
            with self.assertRaises(frappe.RateLimitExceededError):
                guest_access.limit_new_guest(meeting)
        keys = frappe.cache.get_keys("rl:suite.meet.api.new_guest")
        self.assertEqual(len(keys), 4)
        for key in keys:
            self.assertTrue(0 < frappe.cache.ttl(key) <= 60 * 60)

    def test_guessing_links_is_refused_even_when_a_link_works(self):
        for open_link in (
            route,
            room_preview,
            lambda link: enter(link, uuid4().hex, guest_name="Guesser"),
        ):
            self._use_network("guesser")
            frappe.set_user("Guest")
            for number in range(20):
                with suppress(frappe.PermissionError):
                    open_link(f"wrong-link-{number}")
            for refused in (route, room_preview, open_link):
                with self.assertRaisesRegex(frappe.RateLimitExceededError, "Too many attempts"):
                    refused(self.meeting.name)
            frappe.set_user(self.host_email)
            self.assertTrue(room_preview(self.meeting.name)["title"])

    def test_an_office_opening_the_same_links_is_not_guessing(self):
        self._use_network("office")
        closed = self._create_meeting(self.host_email)
        closed.db_set("allow_guest", 0)
        frappe.set_user("Guest")
        for _ in range(30):
            self.assertEqual(route(closed.name), {"unavailable": "denied"})
            self.assertTrue(room_preview(self.meeting.name)["title"])

    def test_opening_a_colleagues_closed_meetings_is_not_guessing(self):
        frappe.set_user(self.outsider_email)
        with patch.object(guest_access, "WRONG_LINKS", 1):
            self.meeting.db_set("allow_guest", 0)
            self.assertEqual(room_preview(self.meeting.name), {"title": ""})
            self.assertNotEqual(route(self.meeting.name), {"unavailable": "denied"})

    def test_only_default_limits_are_fitted_to_an_office(self):
        enter_path = "suite.meet.api.media.enter"
        paths = ["in", [fit_rate_limits_to_an_office.PREVIEW, enter_path]]
        for change, limits in (
            ({"blocked_ips": "192.0.2.1"}, [10, 300]),
            ({"methods": "GET"}, [10, 300]),
            ({}, [600, 1200]),
        ):
            frappe.db.delete("Rate Limit", {"method_path": paths})
            for row in (
                create_rate_limit(fit_rate_limits_to_an_office.PREVIEW, limit=10, seconds=60),
                create_rate_limit(enter_path, limit=300, seconds=60, ip_based=False),
            ):
                row.db_set(change)
            fit_rate_limits_to_an_office.execute()
            found = frappe.get_all("Rate Limit", {"method_path": paths}, pluck="limit")
            self.assertEqual(sorted(found), limits)

    def test_a_room_that_refuses_guests_says_so(self):
        self.meeting.db_set("allow_guest", 0)
        frappe.set_user("Guest")
        with self.assertRaisesRegex(frappe.ValidationError, "Guests are not allowed"):
            join_as_guest(self.meeting.name, "Policy Guest")

    def test_a_signed_in_suite_guest_joins_only_where_outside_guests_may(self):
        guest = self._ensure_user("suite-guest-meet@agency.example", "Suite Guest")
        guest.remove_roles("Suite User")
        guest.add_roles("Suite Guest")
        self.meeting.db_set({"meeting_type": "open", "allow_guest": 0})

        frappe.set_user(self.member_email)
        self.assertTrue(self.meeting.can_join(self.member_email))
        frappe.set_user(guest.name)
        self.assertFalse(self.meeting.can_join(guest.name))

        self.meeting.db_set("allow_guest", 1)
        self.assertTrue(self.meeting.can_join(guest.name))
        self.meeting.db_set("meeting_type", "restricted")
        self.assertEqual(self.meeting.join(guest.name)["status"], "waiting_for_approval")
        self.meeting.db_set("meeting_type", "open")
        self.assertEqual(self.meeting.join(guest.name)["status"], "joined")

    def test_expired_or_deleted_guest_session_cannot_reconnect(self):
        frappe.set_user("Guest")
        waiting = join_as_guest(self.meeting.name, "Expired Guest")
        guest_id = waiting["guest_id"]
        frappe.set_user(self.host_email)
        self.meeting.approve_join_request(guest_id)
        frappe.set_user("Guest")
        with (
            patch(
                "suite.meet.guest_access.time.time",
                return_value=int(time.time()) + guest_access.LEASE_TTL + 1,
            ),
            self.assertRaises(frappe.PermissionError),
        ):
            authorize(self.meeting.name, guest_id, waiting["guest_session_token"])

    def test_rejected_guest_session_cannot_reconnect(self):
        frappe.set_user("Guest")
        waiting = join_as_guest(self.meeting.name, "Rejected Guest")
        guest_id = waiting["guest_id"]
        frappe.set_user(self.host_email)
        self.meeting.reject_join_request(guest_id)

        frappe.set_user("Guest")
        self.assertEqual(
            validate_guest_session(
                self.meeting.name,
                guest_id,
                waiting["guest_session_token"],
            ),
            {"valid": False, "status": "rejected"},
        )
        self.assertGreater(frappe.cache.ttl(guest_access._guest_key(guest_id)), 0)
        self.assertLessEqual(
            frappe.cache.ttl(guest_access._guest_key(guest_id)),
            guest_access.TERMINAL_TTL,
        )
        with self.assertRaises(frappe.PermissionError):
            authorize(self.meeting.name, guest_id, waiting["guest_session_token"])

    def test_guest_status_validation_fails_closed_without_valid_proof_or_redis(self):
        frappe.set_user("Guest")
        waiting = join_as_guest(self.meeting.name, "Status Proof Guest")

        self.assertEqual(
            validate_guest_session(
                self.meeting.name,
                waiting["guest_id"],
                "wrong-private-proof",
            ),
            {"valid": False},
        )
        with (
            patch("suite.meet.guest_access.frappe.cache.get", side_effect=ConnectionError),
            self.assertRaises(ConnectionError),
        ):
            validate_guest_session(
                self.meeting.name,
                waiting["guest_id"],
                waiting["guest_session_token"],
            )

    def test_a_banned_guest_is_refused(self):
        self.meeting.db_set("meeting_type", "open")
        frappe.set_user("Guest")
        joined = join_as_guest(self.meeting.name, "Banned Guest")

        frappe.set_user(self.host_email)
        self.meeting.ban_guest(joined["guest_id"])
        frappe.set_user("Guest")

        self.assertEqual(
            validate_guest_session(
                self.meeting.name,
                joined["guest_id"],
                joined["guest_session_token"],
            ),
            {"valid": False, "status": "banned"},
        )
        with self.assertRaises(frappe.PermissionError):
            authorize(
                self.meeting.name,
                joined["guest_id"],
                joined["guest_session_token"],
            )

    def test_guest_admission_never_writes_participant_child_rows(self):
        frappe.set_user("Guest")
        waiting = join_as_guest(self.meeting.name, "Ephemeral Guest")
        frappe.set_user(self.host_email)

        self.meeting.approve_join_request(waiting["guest_id"])

        self.meeting.reload()
        self.assertNotIn(waiting["guest_id"], self.meeting.get_members())
        self.assertNotIn(waiting["guest_id"], self.meeting.get_waiting_room())
        self.assertNotIn(waiting["guest_id"], self.meeting.get_table_users("banned_users"))

    def test_redis_failure_creates_no_guest_or_room_mutation(self):
        frappe.set_user("Guest")
        with (
            patch("suite.meet.guest_access.frappe.cache.pipeline", side_effect=ConnectionError),
            self.assertRaises(ConnectionError),
        ):
            join_as_guest(self.meeting.name, "Unavailable Redis")

        self.meeting.reload()
        self.assertFalse(any(user.startswith("guest_") for user in self.meeting.get_members()))
        self.assertFalse(any(user.startswith("guest_") for user in self.meeting.get_waiting_room()))

    def test_waiting_room_apis_reject_member_and_outsider(self):
        self._join_waiting(self.member_email)

        for user in (self.member_email, self.outsider_email):
            with self.subTest(user=user):
                frappe.set_user(user)
                with self.assertRaises(frappe.ValidationError):
                    self.meeting.get_waiting_room_details()
                with self.assertRaises(frappe.ValidationError):
                    self.meeting.approve_join_request(self.member_email)
                with self.assertRaises(frappe.ValidationError):
                    self.meeting.reject_join_request(self.member_email)
                with self.assertRaises(frappe.ValidationError):
                    self.meeting.approve_all_join_requests()
                with self.assertRaises(frappe.ValidationError):
                    self.meeting.promote_to_cohost(self.member_email)
                with self.assertRaises(frappe.ValidationError):
                    frappe.get_doc("Meet Room", self.meeting.name).update_settings(host_only_chat=1)

        self.meeting.reload()
        self.assertIn(self.member_email, self.meeting.get_waiting_room())
        self.assertNotIn(self.member_email, self.meeting.get_members())

    def test_host_can_promote_authenticated_member_to_cohost(self):
        self.meeting.add_user_to_table("members", self.member_email, save=True, ignore_permissions=True)
        frappe.set_user(self.host_email)

        result = self.meeting.promote_to_cohost(self.member_email)

        self.meeting.reload()
        self.assertEqual(result["user_id"], self.member_email)
        self.assertIn(self.member_email, self.meeting.get_co_hosts())

        frappe.set_user(self.member_email)
        frappe.get_doc("Meet Room", self.meeting.name).check_permission("read")
        self.meeting.reload()
        self.assertTrue(self.meeting.is_host_or_cohost(self.member_email))

    def test_cohost_cannot_promote_member_to_cohost(self):
        self.meeting.add_user_to_table("members", self.member_email, save=True, ignore_permissions=True)
        self.meeting.add_user_to_table("members", self.outsider_email, save=True, ignore_permissions=True)
        self.meeting.add_user_to_table("co_hosts", self.outsider_email, save=True, ignore_permissions=True)
        frappe.set_user(self.outsider_email)

        with self.assertRaisesRegex(frappe.ValidationError, "Only the meeting host"):
            self.meeting.promote_to_cohost(self.member_email)

        self.meeting.reload()
        self.assertNotIn(self.member_email, self.meeting.get_co_hosts())

    def test_host_cannot_promote_unauthenticated_member_to_cohost(self):
        unauthenticated_users = ("guest_123", "missing-user@example.com")
        for user in unauthenticated_users:
            self.meeting.add_user_to_table("members", user, save=True, ignore_permissions=True)

        frappe.set_user(self.host_email)
        for user in unauthenticated_users:
            with self.subTest(user=user):
                with self.assertRaisesRegex(frappe.ValidationError, "Only authenticated users"):
                    self.meeting.promote_to_cohost(user)

    def test_approval_atomically_moves_waiting_user_to_members(self):
        self._join_waiting(self.member_email)
        frappe.set_user(self.host_email)

        self.meeting.approve_join_request(self.member_email)

        self.meeting.reload()
        self.assertNotIn(self.member_email, self.meeting.get_waiting_room())
        self.assertEqual(self.meeting.get_members().count(self.member_email), 1)

    def test_rejection_removes_and_bans_waiting_user_once(self):
        self._join_waiting(self.member_email)
        frappe.set_user(self.host_email)

        self.meeting.reject_join_request(self.member_email)

        self.meeting.reload()
        self.assertNotIn(self.member_email, self.meeting.get_waiting_room())
        self.assertEqual(self.meeting.get_table_users("banned_users").count(self.member_email), 1)

    def test_approve_all_moves_every_waiting_user_and_handles_empty_room(self):
        another = "another-member-meet@example.com"
        self._ensure_user(another, "Another")
        self._join_waiting(self.member_email)
        self._join_waiting(another)
        frappe.set_user(self.host_email)

        self.meeting.approve_all_join_requests()
        self.meeting.approve_all_join_requests()

        self.meeting.reload()
        self.assertEqual(self.meeting.get_waiting_room(), [])
        self.assertTrue({self.member_email, another}.issubset(self.meeting.get_members()))

    def test_approve_all_does_not_reenter_single_guest_endpoint(self):
        waiting = join_as_guest(self.meeting.name, "Bulk Guest")
        frappe.set_user(self.host_email)

        with patch.object(
            MeetRoom,
            "approve_join_request",
            side_effect=AssertionError("bulk approval re-entered the single endpoint"),
        ):
            self.meeting.approve_all_join_requests()

        self.assertIn(
            waiting["guest_id"],
            [lease.guest_id for lease in guest_access.list_admitted(self.meeting.name)],
        )

    def _join_waiting(self, user: str):
        frappe.set_user(user)
        self.meeting.reload()
        self.assertEqual(self.meeting.join(user)["status"], "waiting_for_approval")

    def _use_network(self, name: str) -> None:
        self.addCleanup(setattr, frappe.local, "request_ip", getattr(frappe.local, "request_ip", None))
        frappe.local.request_ip = f"{name}-{frappe.generate_hash(length=12)}"

    def _ensure_user(self, email: str, first_name: str):
        if frappe.db.exists("User", email):
            return frappe.get_doc("User", email)

        user = frappe.get_doc(
            {
                "doctype": "User",
                "email": email,
                "first_name": first_name,
                "enabled": 1,
                "new_password": "password",
            }
        )
        user.insert(ignore_permissions=True)
        return user

    def _create_meeting(self, owner: str, meeting_type: str = "open"):
        frappe.set_user(owner)
        meeting = frappe.get_doc(
            {
                "doctype": "Meet Room",
                "meeting_type": meeting_type,
                "allow_guest": 1,
            }
        )
        meeting.insert(ignore_permissions=True)
        return meeting
