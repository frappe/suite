"""The site's connection to Mailroom, with only the network replaced."""

import json
from unittest.mock import patch

import frappe
import requests
from frappe.tests import IntegrationTestCase

from suite import mail
from suite.mail import mailroom, suite_cloud
from suite.mail.api.account import get_user_info
from suite.mail.mailroom import MailroomCredentialsError, MailroomUnavailableError
from suite.mail.suite_cloud import SuiteCloudUnavailableError
from suite.mail.tenant_client import ServiceSuspendedError
from suite.suite_core.utils import SUITE_CLOUD_CONFIG_KEYS

CLOUD = "https://cloud.example.test"
MAILROOM = "https://mailroom.example.test"
JMAP = "https://mail.c1.example.test"
ENTERED = {"mailroom_url": MAILROOM, "mail_tenant": "mt-acme", "mail_tenant_secret": "mail-secret"}


class Network:
    """Suite Cloud and Mailroom as they answer over HTTP."""

    def __init__(self) -> None:
        self.tenants = {"acme": "cloud-secret", "other": "other-secret"}
        self.mail = {"acme": ("mt-acme", "mail-secret"), "other": ("mt-other", "other-mail-secret")}
        self.mail_secrets = dict(self.mail.values())
        self.jmap_url = JMAP
        self.down: set[str] = set()
        self.suspended: set[str] = set()
        self.requests: list[str] = []

    def request(self, session, verb, url, **kwargs) -> requests.Response:
        base, method = url.split("/api/v2/method/")
        self.requests.append(method)
        if base in self.down:
            raise requests.ConnectionError("down")
        tenant, secret = session.headers["Authorization"].removeprefix("Tenant ").split(":")
        secrets = self.tenants if base == CLOUD else self.mail_secrets
        if secrets.get(tenant) != secret:
            return self.refuse(401, "TenantAuthError")
        if tenant in self.suspended:
            return self.refuse(
                403, "TenantSuspendedError", f"Tenant {tenant} is suspended and cannot use the API."
            )
        if method == "suite_cloud.api.tenant.get_mail_settings":
            return self.get_mail_settings(tenant)
        if method == "mailroom.api.mail.domains.list_domains":
            return self.answer(200, {"data": []})
        site = {"tenant": tenant, "title": "Acme"}
        if base == MAILROOM:
            site["jmap_url"] = self.jmap_url
        return self.answer(200, {"data": site})

    def get_mail_settings(self, tenant: str) -> requests.Response:
        if tenant not in self.mail:
            return self.refuse(422, "MailNotConfiguredError")
        mail_tenant, secret = self.mail[tenant]
        settings = {"mailroom_url": MAILROOM, "mail_tenant": mail_tenant, "mail_tenant_secret": secret}
        return self.answer(200, {"data": {**settings, "jmap_url": self.jmap_url}})

    def rotate_mail_secret(self) -> None:
        self.mail["acme"] = ("mt-acme", "new-mail-secret")
        self.mail_secrets["mt-acme"] = "new-mail-secret"

    def refuse(self, status: int, exc_type: str, message: str | None = None) -> requests.Response:
        message = message or f"Refused: {exc_type}"
        return self.answer(status, {"errors": [{"type": exc_type, "message": message}]})

    def answer(self, status: int, payload: dict) -> requests.Response:
        response = requests.Response()
        response.status_code = status
        response._content = json.dumps(payload).encode()
        return response


class MailroomTestCase(IntegrationTestCase):
    def setUp(self) -> None:
        super().setUp()
        frappe.set_user("Administrator")
        frappe.db.savepoint("mailroom_test")
        self.addCleanup(self.start_request)
        self.addCleanup(frappe.db.rollback, save_point="mailroom_test")
        health = ("suite:provider_health", "suite:provider_health_attempt")
        for key in (mailroom.RETRY_KEY, suite_cloud.SUSPENDED_KEY, *health):
            frappe.cache.delete_value(key)
            self.addCleanup(frappe.cache.delete_value, key)
        self.enterContext(patch.dict(frappe.local.conf, {"suite_cloud_fake": 0}))
        self.network = network = Network()
        self.enterContext(
            patch("requests.Session.request", lambda session, *a, **kw: network.request(session, *a, **kw))
        )
        self.enqueue = self.enterContext(patch("frappe.enqueue"))
        self.configure(tenant="acme", secret="cloud-secret")
        mailroom.refresh()
        self.start_request()

    def start_request(self) -> None:
        frappe.clear_document_cache("Mail Settings", "Mail Settings")
        frappe.local.request_cache.clear()
        frappe.clear_messages()
        if hasattr(self, "network"):
            self.network.requests.clear()
            self.enqueue.reset_mock()

    def configure(self, tenant: str | None, secret: str | None) -> None:
        """What whoever runs the site writes into its site config."""

        config = {"suite_cloud_url": CLOUD, "suite_cloud_tenant": tenant, "suite_cloud_secret": secret}
        frappe.local.conf.update(config if tenant else dict.fromkeys(SUITE_CLOUD_CONFIG_KEYS))
        self.start_request()

    def enter(self, **values: str) -> None:
        """What an admin saves in Mail Settings."""

        settings = frappe.get_doc("Mail Settings")
        settings.update(values)
        settings.save()
        frappe.clear_document_cache("Mail Settings", "Mail Settings")
        frappe.local.request_cache.clear()

    def get_connection(self) -> tuple[str | None, str | None]:
        settings = frappe.get_doc("Mail Settings")
        return settings.mail_tenant, settings.get_password("mail_tenant_secret", raise_exception=False)

    def assert_the_secret_is_encrypted(self) -> None:
        self.assertNotIn("mail-secret", frappe.as_json(frappe.db.get_singles_dict("Mail Settings")))

    def get_messages(self) -> str:
        return " ".join(entry["message"] for entry in frappe.get_message_log())


class TestTheConnectionFromSuiteCloud(MailroomTestCase):
    def test_suite_cloud_brings_the_mail_settings_with_it(self) -> None:
        self.assertEqual(self.get_connection(), ("mt-acme", "mail-secret"))
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "mailroom_url"), MAILROOM)
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "server_url"), JMAP)
        self.assert_the_secret_is_encrypted()

        mailroom.get_client().call("mail.domains.list_domains")
        self.assertEqual(self.network.requests, ["mailroom.api.mail.domains.list_domains"])

    def test_the_form_asks_nobody_and_cannot_replace_the_connection_or_the_mail_server(self) -> None:
        self.enter(
            mailroom_url="https://elsewhere.example.test",
            mail_tenant="mt-other",
            mail_tenant_secret="forged",
            server_url="https://mail.elsewhere.example.test",
            spamd_host="spamd.example.test",
        )

        self.assertEqual(self.network.requests, [])
        self.assertEqual(self.get_connection(), ("mt-acme", "mail-secret"))
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "mailroom_url"), MAILROOM)
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "server_url"), JMAP)
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "spamd_host"), "spamd.example.test")


class TestWithoutSuiteCloud(MailroomTestCase):
    """A site whose site config holds no Suite Cloud value, so an admin enters the connection."""

    def setUp(self) -> None:
        super().setUp()
        self.configure(tenant=None, secret=None)

    def test_the_connection_suite_cloud_gave_goes_with_suite_cloud(self) -> None:
        with self.assertRaisesRegex(frappe.ValidationError, "Suite Cloud is not configured"):
            mailroom.get_client()

        self.enter(spamd_host="spamd.example.test")
        self.assertEqual(self.get_connection(), (None, None))
        self.assertEqual(self.network.requests, [])

    def test_an_entered_connection_is_checked_and_brings_the_mail_server_from_mailroom(self) -> None:
        self.network.jmap_url = "https://mail.c2.example.test"
        self.enter(**{**ENTERED, "mailroom_url": MAILROOM + "/"})
        self.assertEqual(self.network.requests, ["mailroom.api.tenant.ping"])
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "mailroom_url"), MAILROOM)
        self.assertEqual(
            frappe.db.get_single_value("Mail Settings", "server_url"), "https://mail.c2.example.test"
        )
        self.assert_the_secret_is_encrypted()

        self.start_request()
        self.enter(server_url="https://mail.elsewhere.example.test")
        self.assertEqual(
            frappe.db.get_single_value("Mail Settings", "server_url"), "https://mail.c2.example.test"
        )
        mailroom.get_client().call("mail.domains.list_domains")
        self.assertEqual(self.network.requests, ["mailroom.api.mail.domains.list_domains"])

    def test_credentials_that_mailroom_refuses_are_not_saved(self) -> None:
        self.enter()
        frappe.db.savepoint("refused_connection")
        with self.assertRaisesRegex(MailroomCredentialsError, "not saved"):
            self.enter(**{**ENTERED, "mail_tenant_secret": "wrong"})
        frappe.db.rollback(save_point="refused_connection")
        self.assertEqual(self.get_connection(), (None, None))

    def test_an_outage_does_not_block_the_save_and_leaves_the_mail_server_to_the_admin(self) -> None:
        self.network.down.add(MAILROOM)
        self.enter(**ENTERED, server_url="https://mail.internal.example.test")
        self.assertIn("could not confirm", self.get_messages())
        self.assertEqual(self.get_connection(), ("mt-acme", "mail-secret"))
        self.assertEqual(
            frappe.db.get_single_value("Mail Settings", "server_url"), "https://mail.internal.example.test"
        )

    def test_a_connection_is_entered_whole_or_not_at_all(self) -> None:
        self.enter()
        with self.assertRaisesRegex(frappe.ValidationError, "together"):
            self.enter(mailroom_url=MAILROOM, mail_tenant="mt-acme")

    def test_a_secret_that_mailroom_later_refuses_is_reported_with_nobody_to_ask(self) -> None:
        self.enter(**ENTERED)
        self.network.mail_secrets["mt-acme"] = "known-only-to-mailroom"
        self.start_request()
        with self.assertRaises(MailroomCredentialsError):
            mailroom.get_client().call("tenant.ping")
        self.assertEqual(self.network.requests, ["mailroom.api.tenant.ping"])
        self.assertFalse(frappe.cache.get_value(mailroom.RETRY_KEY))

    def test_an_entered_connection_opens_mail_administration_with_no_suite_cloud_to_ask(self) -> None:
        self.assertFalse(mail.is_directory_configured())
        self.assertFalse(get_user_info()["has_mail_directory"])

        self.enter(**ENTERED)
        self.start_request()
        self.assertTrue(mail.is_directory_configured())
        self.assertTrue(get_user_info()["has_mail_directory"])
        health = mail.provider_health(refresh=True)
        self.assertEqual(
            (health["has_mail_directory"], health["suspended"], health["stale"]), (True, False, False)
        )
        self.assertEqual(self.network.requests, [])

        frappe.local.conf.update({"suite_cloud_url": CLOUD})
        self.start_request()
        self.assertFalse(mail.is_directory_configured())

    def test_suite_cloud_configured_later_replaces_the_entered_connection(self) -> None:
        self.enter(mailroom_url=MAILROOM, mail_tenant="mt-other", mail_tenant_secret="other-mail-secret")
        self.configure(tenant="acme", secret="cloud-secret")
        self.assertEqual(mailroom.get_client().tenant, "mt-acme")

        mailroom.refresh()
        self.assertEqual(self.get_connection(), ("mt-acme", "mail-secret"))


class TestValidatingCredentials(MailroomTestCase):
    def validate(self) -> dict:
        return frappe.get_doc("Suite Settings").validate_suite_cloud_credentials()

    def test_it_replaces_the_mail_settings(self) -> None:
        self.network.rotate_mail_secret()
        self.network.jmap_url = "https://mail.c2.example.test"
        self.assertEqual(self.validate()["tenant"], "acme")
        self.assertEqual(self.get_connection(), ("mt-acme", "new-mail-secret"))
        self.assertEqual(
            frappe.db.get_single_value("Mail Settings", "server_url"), "https://mail.c2.example.test"
        )
        self.assertNotIn("new-mail-secret", self.get_messages())

    def test_a_tenant_without_mail_is_reported_once_and_loses_the_old_connection(self) -> None:
        del self.network.mail["acme"]
        self.validate()
        self.assertEqual(self.get_connection(), (None, None))
        self.assertEqual(len(frappe.get_message_log()), 1)
        self.assertIn("no mail", self.get_messages())

    def test_an_outage_is_a_503_that_keeps_the_saved_connection(self) -> None:
        self.network.down.add(CLOUD)
        with self.assertRaises(SuiteCloudUnavailableError) as error:
            self.validate()
        self.assertEqual(error.exception.http_status_code, 503)
        self.assertEqual(self.get_connection(), ("mt-acme", "mail-secret"))


class TestRecovery(MailroomTestCase):
    def test_a_site_from_before_mailroom_works_at_once_and_saves_its_connection_later(self) -> None:
        mailroom._save(None)
        self.start_request()
        mailroom.get_client().call("tenant.ping")
        self.assertEqual(self.get_connection(), (None, None))
        self.assertNotIn("secret", str(self.enqueue.call_args))

        with self.change_settings("Mail Settings", server_url="https://internal.example.test"):
            self.start_request()
            mailroom.refresh_job()
            self.assertEqual(self.get_connection(), ("mt-acme", "mail-secret"))
            self.assert_the_secret_is_encrypted()
            self.assertEqual(
                frappe.db.get_single_value("Mail Settings", "server_url"), "https://internal.example.test"
            )

    def test_a_new_mail_secret_is_fetched_once_and_the_call_sent_again(self) -> None:
        self.network.rotate_mail_secret()
        client = mailroom.get_client()
        client.call("mail.domains.create_domain", domain="acme.test")
        client.call("tenant.ping")
        self.assertEqual(
            self.network.requests,
            [
                "mailroom.api.mail.domains.create_domain",
                "suite_cloud.api.tenant.get_mail_settings",
                "mailroom.api.mail.domains.create_domain",
                "mailroom.api.tenant.ping",
            ],
        )
        self.assertEqual(self.get_messages(), "")
        self.enqueue.assert_called_once()

    def test_a_secret_that_suite_cloud_still_gives_is_refused_without_a_second_try(self) -> None:
        self.network.mail_secrets["mt-acme"] = "known-only-to-mailroom"
        for _attempt in range(2):
            with self.assertRaises(MailroomCredentialsError):
                mailroom.get_client().call("tenant.ping")
        self.assertEqual(
            self.network.requests,
            [
                "mailroom.api.tenant.ping",
                "suite_cloud.api.tenant.get_mail_settings",
                "mailroom.api.tenant.ping",
            ],
        )

    def test_an_outage_is_asked_about_once_a_minute_and_reported_as_mail_being_unavailable(self) -> None:
        mailroom._save(None)
        self.network.down.add(CLOUD)
        self.start_request()
        for _attempt in range(2):
            frappe.clear_messages()
            with self.assertRaises(MailroomUnavailableError):
                mailroom.get_client()
            self.assertEqual(len(frappe.get_message_log()), 1)
        self.assertEqual(self.network.requests, ["suite_cloud.api.tenant.get_mail_settings"])

    def test_the_site_config_can_change_the_tenant_without_a_save(self) -> None:
        self.configure(tenant="other", secret="other-secret")
        self.assertEqual(mailroom.get_client().tenant, "mt-other")

    def test_a_late_refresh_does_not_give_the_old_connection_to_the_new_tenant(self) -> None:
        late = mailroom.fetch(suite_cloud.get_client())
        self.configure(tenant="other", secret="other-secret")
        mailroom._save(late)
        self.start_request()
        self.assertEqual(mailroom.get_client().tenant, "mt-other")


class TestSuspension(MailroomTestCase):
    def test_only_suite_cloud_suspends_the_site_and_neither_names_the_tenant(self) -> None:
        mail.provider_health()
        self.start_request()
        self.network.suspended.add("mt-acme")
        with self.assertRaises(ServiceSuspendedError) as refused:
            mailroom.get_client().call("mail.domains.list_domains")
        self.assertEqual(
            str(refused.exception), "Mail is suspended for this site. Contact your administrator."
        )
        self.assertFalse(mail.provider_health()["suspended"])

        self.network.suspended.add("acme")
        with self.assertRaises(ServiceSuspendedError) as refused:
            suite_cloud.get_client().call("tenant.ping")
        self.assertEqual(str(refused.exception), "This site is suspended. Contact your administrator.")
        self.assertTrue(mail.provider_health()["suspended"])

        self.network.suspended.discard("mt-acme")
        mailroom.get_client().call("tenant.ping")
        self.assertTrue(mail.provider_health()["suspended"])
        self.assertEqual(
            self.network.requests,
            [
                "mailroom.api.mail.domains.list_domains",
                "suite_cloud.api.tenant.ping",
                "mailroom.api.tenant.ping",
            ],
        )

    def test_a_suspended_site_is_reported_as_suspended_not_as_a_status_that_could_not_be_loaded(self) -> None:
        self.network.suspended.add("acme")

        health = mail.provider_health(refresh=True)

        self.assertEqual((health["suspended"], health["stale"], health["alerts"]), (True, False, []))

    def test_the_admin_view_says_when_mail_is_down_or_suspended_though_the_site_is_neither(self) -> None:
        health = mail.provider_health(domains=True)
        self.assertEqual((health["mail_service"], health["suspended"]), ("available", False))

        self.network.down.add(MAILROOM)
        self.start_request()
        health = mail.provider_health(domains=True)
        self.assertEqual((health["mail_service"], health["suspended"]), ("unavailable", False))

        self.network.down.discard(MAILROOM)
        self.network.suspended.add("mt-acme")
        self.start_request()
        health = mail.provider_health(domains=True)
        self.assertEqual((health["mail_service"], health["suspended"]), ("suspended", False))
