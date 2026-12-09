"""The site's connection to Flock: Suite Cloud gives it, and a replaced secret never reaches a call."""

import json
from unittest.mock import patch

import frappe
import requests
from frappe.tests import IntegrationTestCase

from suite.meet import flock
from suite.meet.flock import FlockRefusedError, FlockUnavailableError
from suite.suite_core.utils import SUITE_CLOUD_CONFIG_KEYS

CLOUD = "https://cloud.example.test"
FLOCK = "https://flock.example.test"


class Network:
    """Suite Cloud and Flock as they answer over HTTP."""

    def __init__(self) -> None:
        self.tenants = {"acme": "cloud-secret", "other": "other-secret"}
        self.projects = {"acme": ("p-acme", "flock-secret"), "other": ("p-other", "other-flock-secret")}
        self.live = {project: secret for project, secret in self.projects.values()}
        self.suspended: set[str] = set()
        self.down: set[str] = set()
        self.requests: list[str] = []
        self.webhooks: list[tuple[str, dict]] = []

    def request(self, session, verb=None, url=None, method=None, **kwargs) -> requests.Response:
        verb = verb or method
        if url.startswith(FLOCK):
            if url == f"{FLOCK}/v1/webhooks":
                self.webhooks.append((verb, kwargs["json"]))
            return self.flock(url.removeprefix(FLOCK), kwargs["headers"]["Authorization"])
        base, method = url.split("/api/v2/method/")
        self.requests.append(method)
        if base in self.down:
            raise requests.ConnectionError("down")
        tenant, secret = session.headers["Authorization"].removeprefix("Tenant ").split(":")
        if self.tenants.get(tenant) != secret:
            return self.answer(401, {"errors": [{"type": "TenantAuthError", "message": "no"}]})
        if method == "suite_cloud.api.tenant.get_mail_settings":
            return self.answer(422, {"errors": [{"type": "MailNotConfiguredError", "message": "no"}]})
        if method == "suite_cloud.api.tenant.get_meet_settings":
            if tenant not in self.projects:
                return self.answer(422, {"errors": [{"type": "MeetNotConfiguredError", "message": "no"}]})
            project, secret = self.projects[tenant]
            return self.answer(
                200, {"data": {"flock_url": FLOCK, "flock_project": project, "flock_secret": secret}}
            )
        return self.answer(200, {"data": {"tenant": tenant, "title": "Acme"}})

    def flock(self, path: str, authorization: str) -> requests.Response:
        self.requests.append(f"flock{path}")
        if FLOCK in self.down:
            raise requests.ConnectionError("down")
        secret = authorization.removeprefix("Bearer ")
        project = next((p for p, s in self.live.items() if s == secret), None)
        if not project:
            return self.answer(403, {"code": "invalid_credentials"})
        if project in self.suspended:
            return self.answer(403, {"code": "project_suspended"})
        return self.answer(200, {"project": project})

    def rotate(self) -> None:
        self.projects["acme"] = ("p-acme", "new-flock-secret")
        self.live["p-acme"] = "new-flock-secret"

    def answer(self, status: int, payload: dict) -> requests.Response:
        response = requests.Response()
        response.status_code = status
        response._content = json.dumps(payload).encode()
        return response


class FlockTestCase(IntegrationTestCase):
    def setUp(self) -> None:
        super().setUp()
        frappe.set_user("Administrator")
        frappe.db.savepoint("flock_test")
        self.addCleanup(self.start_request)
        self.addCleanup(frappe.db.rollback, save_point="flock_test")
        for key in (flock.RETRY_KEY, "suite:provider_suspended"):
            frappe.cache.delete_value(key)
            self.addCleanup(frappe.cache.delete_value, key)
        self.enterContext(patch.dict(frappe.local.conf, {"suite_cloud_fake": 0}))
        self.network = network = Network()
        self.enterContext(
            patch("requests.Session.request", lambda session, *a, **kw: network.request(session, *a, **kw))
        )
        self.enqueue = self.enterContext(patch("frappe.enqueue"))
        self.configure("acme", "cloud-secret")
        flock.refresh()
        self.start_request()

    def start_request(self) -> None:
        frappe.clear_document_cache("Meet Settings", "Meet Settings")
        frappe.local.request_cache.clear()
        frappe.clear_messages()
        if hasattr(self, "network"):
            self.network.requests.clear()
            self.enqueue.reset_mock()

    def configure(self, tenant: str | None, secret: str | None) -> None:
        config = {"suite_cloud_url": CLOUD, "suite_cloud_tenant": tenant, "suite_cloud_secret": secret}
        frappe.local.conf.update(config if tenant else dict.fromkeys(SUITE_CLOUD_CONFIG_KEYS))
        self.start_request()

    def saved(self) -> tuple:
        settings = frappe.get_doc("Meet Settings")
        return (
            settings.flock_url,
            settings.flock_project,
            settings.get_password("flock_secret", raise_exception=False),
        )


class TestTheConnection(FlockTestCase):
    def test_suite_cloud_gives_the_connection_and_the_secret_is_encrypted(self) -> None:
        self.assertEqual(self.saved(), (FLOCK, "p-acme", "flock-secret"))
        self.assertNotIn("flock-secret", frappe.as_json(frappe.db.get_singles_dict("Meet Settings")))
        self.assertEqual(flock.get_client().call("sessions/ensure", {"room": "r"}), {"project": "p-acme"})
        self.assertEqual(self.network.requests, ["flock/v1/sessions/ensure"])

    def test_the_form_cannot_change_the_connection(self) -> None:
        settings = frappe.get_doc("Meet Settings")
        settings.update({"flock_url": "https://evil.test", "flock_project": "p-other"})
        settings.save()
        self.assertEqual(self.saved(), (FLOCK, "p-acme", "flock-secret"))

    def test_a_tenant_without_meet_loses_the_old_connection(self) -> None:
        del self.network.projects["acme"]
        self.assertIsNone(flock.refresh())
        self.assertEqual(self.saved(), (None, None, None))

    def test_a_connection_from_another_tenant_is_never_used(self) -> None:
        self.configure("other", "other-secret")
        self.assertEqual(flock.get_client().call("grants", {}), {"project": "p-other"})
        self.assertEqual(
            self.network.requests, ["suite_cloud.api.tenant.get_meet_settings", "flock/v1/grants"]
        )
        self.enqueue.assert_called_once()

    def test_validating_credentials_refreshes_meet_and_survives_its_failure(self) -> None:
        self.network.rotate()
        frappe.get_doc("Suite Settings").validate_suite_cloud_credentials()
        self.assertEqual(self.saved()[2], "new-flock-secret")
        self.network.down.add(CLOUD)
        self.assertRaises(Exception, frappe.get_doc("Suite Settings").validate_suite_cloud_credentials)
        self.network.down.clear()
        frappe.clear_messages()
        with patch.object(flock, "refresh", side_effect=RuntimeError("Suite Cloud has no get_meet_settings")):
            frappe.get_doc("Suite Settings").validate_suite_cloud_credentials()
        self.assertEqual(len(frappe.get_message_log()), 1)
        self.assertIn("Meet could not read its connection now.", frappe.get_message_log()[0]["message"])


class TestRotation(FlockTestCase):
    def test_a_new_secret_is_fetched_once_and_the_call_sent_again(self) -> None:
        self.network.rotate()
        client = flock.get_client()
        self.assertEqual(client.call("sessions/ensure", {"room": "r"}), {"project": "p-acme"})
        client.call("grants", {"room": "r"})
        self.assertEqual(
            self.network.requests,
            [
                "flock/v1/sessions/ensure",
                "suite_cloud.api.tenant.get_meet_settings",
                "flock/v1/sessions/ensure",
                "flock/v1/grants",
            ],
        )
        self.enqueue.assert_called_once()

    def test_a_secret_that_suite_cloud_still_gives_is_refused_without_a_second_try(self) -> None:
        self.network.live["p-acme"] = "known-only-to-flock"
        for _attempt in range(2):
            with self.assertRaises(FlockRefusedError) as ctx:
                flock.get_client().call("grants", {})
            self.assertEqual(ctx.exception.code, "invalid_credentials")
        self.assertEqual(
            self.network.requests,
            [
                "flock/v1/grants",
                "suite_cloud.api.tenant.get_meet_settings",
                "flock/v1/grants",
            ],
        )

    def test_a_suspension_is_not_a_reason_to_ask_again(self) -> None:
        self.network.suspended.add("p-acme")
        with self.assertRaises(FlockRefusedError) as ctx:
            flock.get_client().call("grants", {})
        self.assertEqual(ctx.exception.code, "project_suspended")
        self.assertEqual(self.network.requests, ["flock/v1/grants"])

    def test_outages_are_unavailable_and_asked_about_once_a_minute(self) -> None:
        self.network.down.add(FLOCK)
        self.assertRaises(FlockUnavailableError, flock.get_client().call, "grants", {})
        flock._save(None)
        self.network.down.add(CLOUD)
        self.start_request()
        for _attempt in range(2):
            self.assertRaises(FlockUnavailableError, flock.get_client)
        self.assertEqual(self.network.requests, ["suite_cloud.api.tenant.get_meet_settings"])


class TestRecordingWebhook(FlockTestCase):
    def test_each_refresh_points_recording_events_at_the_site_with_one_stored_key(self) -> None:
        secret = flock.webhook_secret()
        self.assertGreaterEqual(len(secret), 32)
        self.assertNotIn(secret, frappe.as_json(frappe.db.get_singles_dict("Meet Settings")))
        flock.refresh()
        self.assertEqual(flock.webhook_secret(), secret)
        url = frappe.utils.get_url("/api/method/suite.meet.api.media.platform_event")
        self.assertEqual(self.network.webhooks, [("POST", {"url": url, "secret": secret})] * 2)

    def test_the_form_keeps_the_key(self) -> None:
        secret = flock.webhook_secret()
        frappe.get_doc("Meet Settings").save()
        self.start_request()
        self.assertEqual(flock.webhook_secret(), secret)

    def test_a_refused_registration_keeps_the_connection(self) -> None:
        self.network.down.add(FLOCK)
        flock.refresh()
        self.assertEqual(self.saved(), (FLOCK, "p-acme", "flock-secret"))

    def test_a_call_without_a_payload_is_a_get(self) -> None:
        with patch("requests.request", wraps=requests.request) as request:
            flock.get_client().call("operations/abc")
        self.assertEqual(request.call_args.args[0], "GET")
        self.assertEqual(self.network.requests, ["flock/v1/operations/abc"])
