"""Which products a failed Mail setup closes."""

from unittest.mock import patch

import frappe
import requests
from frappe.auth import CookieManager, LoginManager
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.utils import add_to_date, now_datetime, set_request
from frappe.utils.password import update_password

from suite import mail
from suite.composition import access
from suite.composition.access import AccountSetupRequired, PasswordChangeRequired, require_access
from suite.mail import health
from suite.mail.mailroom import MailroomUnavailableError
from suite.mail.suite_cloud import SuiteCloudClient
from suite.mail.tests.test_suite_cloud_client import _frappe_error
from suite.mail.tests.test_suite_cloud_directory import SUITE_CLOUD, SuiteCloudTestCase
from suite.suite_core.account_state import write as write_account_state

USER = "failed-setup@example.test"


class TestFailedSetupGate(UnitTestCase):
    def setUp(self):
        super().setUp()
        self.enterContext(patch("suite.mail.mailroom.is_configured", return_value=True))
        self.enterContext(patch.object(mail, "provider_health", return_value={"suspended": False}))
        self.enterContext(patch.object(access, "read", return_value={"status": "Setup failed"}))
        self.enterContext(patch.object(access, "is_suite_admin", return_value=False))
        self.enterContext(patch.object(access, "is_system_manager", return_value=False))
        self.enterContext(patch.object(access.security, "is_enrollment_overdue", return_value=False))
        self.enterContext(patch.object(frappe.db, "get_value", return_value=None))

    def test_drive_and_writer_stay_open(self):
        for method in ("suite.drive.http.routes.node_children", "suite.writer.http.routes.document"):
            with self.subTest(method=method):
                require_access(USER, method=method)

    def test_mail_and_calendar_are_refused(self):
        for method in ("suite.mail.http.routes.inbox_summary", "suite.calendar.http.routes.events"):
            with self.subTest(method=method), self.assertRaises(AccountSetupRequired):
                require_access(USER, method=method)

    def test_v1_method_paths_are_refused(self):
        previous_request = getattr(frappe.local, "request", None)
        previous_user = getattr(frappe.session, "user", None)
        previous_cmd = frappe.form_dict.get("cmd")
        self.addCleanup(setattr, frappe.session, "user", previous_user)
        if previous_cmd is None:
            self.addCleanup(frappe.form_dict.pop, "cmd", None)
        else:
            self.addCleanup(frappe.form_dict.__setitem__, "cmd", previous_cmd)
        if previous_request is None:
            self.addCleanup(lambda: hasattr(frappe.local, "request") and delattr(frappe.local, "request"))
        else:
            self.addCleanup(setattr, frappe.local, "request", previous_request)

        frappe.session.user = USER
        frappe.form_dict.pop("cmd", None)
        for path in (
            "/api/v1/method/suite.mail.api.mail.get_mailboxes",
            "/api/v1/method/suite.mail.api.mail.get_mailboxes/",
            "/api/v1/method/suite.calendar.api.get_calendars",
            "/api/method/suite.mail.api.mail.get_mailboxes",
        ):
            with self.subTest(path=path), self.assertRaises(AccountSetupRequired):
                set_request(path=path, method="GET")
                access.authenticated_request()

        set_request(path="/api/v1/method/suite.drive.http.routes.node_children", method="GET")
        access.authenticated_request()

    def test_doctype_mounts_and_generic_client_methods_are_refused_for_mail_and_calendar(self):
        previous_request = getattr(frappe.local, "request", None)
        previous_user = getattr(frappe.session, "user", None)
        previous_form = dict(frappe.form_dict)
        self.addCleanup(setattr, frappe.session, "user", previous_user)
        self.addCleanup(lambda: (frappe.form_dict.clear(), frappe.form_dict.update(previous_form)))
        if previous_request is None:
            self.addCleanup(lambda: hasattr(frappe.local, "request") and delattr(frappe.local, "request"))
        else:
            self.addCleanup(setattr, frappe.local, "request", previous_request)

        modules = {
            "Address Book": "Mail",
            "JMAP Account": "Mail",
            "Mail Message": "Mail",
            "Mail Exchange": "Mail",
            "Mail Signature": "Mail",
            "Mail Settings": "Mail",
            "Mail Sync History": "Mail",
            "Mail Account Request": "Mail",
            "Mail Client Configuration": "Mail",
            "Spam Check Log": "Mail",
            "User Account": "Mail",
            "User Settings": "Mail",
            "Calendar": "Calendar",
            "Calendar Event": "Calendar",
            "Booking Page": "Calendar",
            "Calendar Exchange": "Calendar",
            "Meet Room": "Meet",
            "Drive Node": "Drive",
            "Writer Document": "Writer",
            "Spreadsheet": "Sheets",
            "Presentation": "Slides",
            "File": "Core",
        }

        self.enterContext(patch.object(access, "_doctype_modules", return_value=modules))
        frappe.session.user = USER

        refused = (
            ("/api/v2/method/Address Book/fetch_address_books", "GET", {}),
            ("/api/v2/method/Address%20Book/fetch_address_books", "GET", {}),
            ("/api/v2/method/Calendar/get_events", "GET", {}),
            ("/api/v2/document/Mail Message/m1", "GET", {}),
            ("/api/v2/document/Mail Message/m1/method/submit/", "POST", {}),
            ("/api/v2/doctype/Booking Page/count", "GET", {}),
            ("/api/v2/discovery/doctype/Mail Message", "GET", {}),
            ("/api/resource/Mail Message/m1", "GET", {}),
            ("/api/v1/resource/Booking Page/bp1", "GET", {}),
            (
                "/api/v2/method/run_doc_method",
                "POST",
                {"document": '{"doctype": "Mail Exchange", "name": "ex1"}', "method": "cancel_exchange"},
            ),
            (
                "/api/method/run_doc_method",
                "POST",
                {"dt": "Mail Exchange", "dn": "ex1", "method": "cancel_exchange"},
            ),
            (
                "/api/method/frappe.client.get_value",
                "POST",
                {"doctype": "Calendar Exchange", "filters": {}},
            ),
            (
                "/api/v2/method/bulk_delete",
                "POST",
                {"docs": [{"doctype": "Mail Signature", "name": "sig1"}]},
            ),
            (
                "/api/v2/method/bulk_update",
                "POST",
                {"docs": [{"doctype": "Mail Signature", "name": "sig1", "title": "x"}]},
            ),
            (
                "/api/method/frappe.utils.print_format.download_multi_pdf",
                "POST",
                {"doctype": '{"Mail Message": ["m1"]}'},
            ),
            (
                "/api/method/frappe.utils.print_format.download_multi_pdf_async",
                "POST",
                {"doctype": {"Mail Message": ["m1"]}},
            ),
            (
                "/api/method/runserverobj",
                "POST",
                {"docs": '{"doctype": "Mail Message", "name": "m1"}'},
            ),
            (
                "/",
                "POST",
                {
                    "cmd": "frappe.desk.form.save.savedocs",
                    "doc": '{"doctype": "Mail Message", "name": "m1"}',
                },
            ),
            (
                "/api/v2/method/upload_file",
                "POST",
                {"doctype": "Mail Message", "docname": "m1"},
            ),
            (
                "/api/v2/method/upload_file",
                "POST",
                {"method": "suite.mail.api.mail.sync_changes"},
            ),
            (
                "/api/method/frappe.model.mapper.make_mapped_doc",
                "POST",
                {"method": "suite.mail.api.mail.get_mailboxes", "source_name": "acct"},
            ),
            (
                "/api/method/frappe.desk.search.search_link",
                "GET",
                {"doctype": "User", "query": "suite.mail.api.mail.get_mailboxes"},
            ),
            (
                "/api/method/frappe.desk.form.utils.add_comment",
                "POST",
                {"reference_doctype": "Mail Message", "reference_name": "m1"},
            ),
            (
                "/api/v2/mcp",
                "POST",
                {"params": {"name": "get_document", "arguments": {"doctype": "Mail Message", "name": "m1"}}},
            ),
            (
                "/api/v2/mcp/",
                "POST",
                {
                    "params": {
                        "name": "call_method",
                        "arguments": {"method": "suite.mail.api.mail.get_mailboxes"},
                    }
                },
            ),
            (
                "/api/v2/mcp",
                "POST",
                {
                    "params": {
                        "name": "call_method",
                        "arguments": {
                            "method": "frappe.client.get_value",
                            "args": {"doctype": "Mail Message"},
                        },
                    }
                },
            ),
            ("/printview", "GET", {"doctype": "Mail Message", "name": "m1"}),
            ("/printview.html", "GET", {"doctype": "Mail Signature", "name": "s1"}),
            ("/printpreview", "GET", {"doctype": "Mail Message", "name": "m1"}),
            ("/printpreview.html", "GET", {"doctype": "Mail Message", "name": "m1"}),
            ("/Mail Signature/s1", "GET", {}),
            ("/Mail%20Message/m1", "GET", {}),
            ("/Booking Page/bp1", "GET", {}),
            (
                "/api/method/frappe.www.printview.get_html_and_style",
                "GET",
                {"doc": "Mail Signature", "name": "s1"},
            ),
            (
                "/api/method/frappe.desk.calendar.update_event",
                "POST",
                {"args": '{"doctype": "Calendar Event", "name": "e1"}'},
            ),
            (
                "/api/method/frappe.desk.form.assign_to.add",
                "POST",
                {"args": {"doctype": "Mail Message", "name": "m1"}},
            ),
            (
                "/api/method/frappe.model.mapper.map_docs",
                "POST",
                {"target_doc": '{"doctype": "Mail Message"}'},
            ),
            (
                "/api/method/frappe.desk.doctype.number_card.number_card.get_result",
                "POST",
                {"doc": '{"document_type": "Mail Message"}'},
            ),
            (
                "/api/method/frappe.core.doctype.data_export.exporter.export_data",
                "POST",
                {"doctype": ["Mail Message"], "with_data": 1},
            ),
            (
                "/api/method/frappe.core.doctype.data_export.exporter.export_data",
                "POST",
                {"doctype": '["Mail Message"]', "with_data": 1},
            ),
            ("/api/v2/document/Mail Settings/Mail Settings", "GET", {}),
            ("/api/v2/document/JMAP Account/acct-1", "GET", {}),
        )
        self.addCleanup(frappe.clear_messages)
        for path, verb, form in refused:
            with self.subTest(refused_path=path, form=form), self.assertRaises(AccountSetupRequired):
                frappe.form_dict.clear()
                frappe.form_dict.update(form)
                set_request(path=path, method=verb)
                access.authenticated_request()

        frappe.clear_messages()
        allowed = (
            ("/api/v2/document/Meet Room/room-1/method/approve_join_request", "POST", {}),
            ("/api/resource/Drive Node/n1", "GET", {}),
            ("/api/v2/document/Writer Document/w1", "GET", {}),
            ("/api/resource/Spreadsheet/s1", "GET", {}),
            ("/api/v2/document/Presentation/p1", "GET", {}),
            ("/api/method/frappe.client.get", "GET", {"doctype": "File", "name": "f1"}),
            (
                "/api/method/frappe.desk.form.save.savedocs",
                "POST",
                {"doc": '{"doctype": "Drive Node", "Calendar": "ignored"}'},
            ),
            ("/api/v2/method/upload_file", "POST", {"doctype": "Drive Node", "docname": "n1"}),
            ("/api/resource/NoSuchDocType/x", "GET", {}),
            (
                "/api/v2/mcp",
                "POST",
                {"params": {"name": "get_document", "arguments": {"doctype": "Drive Node", "name": "n1"}}},
            ),
            (
                "/api/v2/mcp",
                "POST",
                {
                    "params": {
                        "name": "call_method",
                        "arguments": {"method": "suite.mail.api.spamd.scan"},
                    }
                },
            ),
            ("/printview", "GET", {"doctype": "Drive Node", "name": "n1"}),
            ("/mail/inbox", "GET", {}),
            ("/calendar/week", "GET", {}),
        )
        for path, verb, form in allowed:
            with self.subTest(allowed_path=path, form=form):
                frappe.form_dict.clear()
                frappe.form_dict.update(form)
                set_request(path=path, method=verb)
                access.authenticated_request()

        self.assertEqual(frappe.get_message_log(), [])

        for role_patch in (
            patch.object(access, "is_suite_admin", return_value=True),
            patch.object(access, "is_system_manager", return_value=True),
        ):
            with role_patch:
                for path, form in (
                    ("/api/v2/document/Mail Settings/Mail Settings", {}),
                    ("/api/v2/document/User Settings/u2", {}),
                    ("/api/v2/document/User Account/ua1", {}),
                    ("/api/v2/document/Spam Check Log/scl1", {}),
                    ("/api/v2/document/Mail Client Configuration/mcc1", {}),
                    ("/api/v2/document/Mail Sync History/msh1", {}),
                    (
                        "/api/method/frappe.desk.search.search_link",
                        {"doctype": "JMAP Account", "reference_doctype": "User Account"},
                    ),
                    (
                        "/api/method/frappe.desk.form.load.getdoc",
                        {"doctype": "Mail Settings", "name": "Mail Settings"},
                    ),
                    ("/api/method/frappe.desk.reportview.get", {"doctype": "Mail Account Request"}),
                ):
                    frappe.form_dict.clear()
                    frappe.form_dict.update(form)
                    set_request(path=path, method="GET")
                    access.authenticated_request()

                with self.assertRaises(AccountSetupRequired):
                    frappe.form_dict.clear()
                    set_request(path="/api/v2/document/Mail Message/m1", method="GET")
                    access.authenticated_request()

        with patch.object(access, "is_system_manager", return_value=True):
            with self.assertRaises(AccountSetupRequired):
                frappe.form_dict.clear()
                set_request(path="/api/method/suite.mail.api.admin.list_accounts", method="GET")
                access.authenticated_request()

        for special_user in ("Guest", "Administrator"):
            frappe.session.user = special_user
            frappe.form_dict.clear()
            set_request(path="/api/v2/document/Mail Message/m1", method="GET")
            access.authenticated_request()


SPAM_SCAN_METHODS = (
    "suite.mail.api.spamd.scan",
    "suite.mail.api.spamd.get_spam_score",
    "mail.api.spamd.scan",
    "mail.api.spamd.get_spam_score",
)


class TestSpamScanWithoutMailAccount(UnitTestCase):
    """A service user with an API key and no business Mail account."""

    def setUp(self):
        super().setUp()
        self.enterContext(patch("suite.mail.mailroom.is_configured", return_value=True))
        self.health = self.enterContext(
            patch.object(mail, "provider_health", return_value={"suspended": False})
        )
        self.enterContext(patch.object(access, "read", return_value={}))
        self.enterContext(patch.object(access, "is_suite_admin", return_value=False))
        self.enterContext(patch.object(access, "is_system_manager", return_value=False))
        self.enterContext(patch.object(access.security, "is_enrollment_overdue", return_value=False))
        self.enterContext(patch.object(frappe.db, "get_value", return_value=None))

    def test_spam_scanning_is_open(self):
        for method in SPAM_SCAN_METHODS:
            with self.subTest(method=method):
                require_access(USER, method=method)

    def test_mailbox_methods_are_still_refused(self):
        for method in ("mail.api.outbound.send_raw", "suite.mail.api.inbound.pull", "mail.api.auth.validate"):
            with self.subTest(method=method), self.assertRaises(AccountSetupRequired):
                require_access(USER, method=method)

    def test_a_suspended_site_still_refuses_spam_scanning(self):
        self.health.return_value = {"suspended": True}
        for method in SPAM_SCAN_METHODS:
            with self.subTest(method=method), self.assertRaisesRegex(frappe.PermissionError, "suspended"):
                require_access(USER, method=method)


class TestSuspendedSite(SuiteCloudTestCase):
    def setUp(self):
        self.enterContext(patch.object(frappe.db, "commit"))
        super().setUp()
        frappe.cache.delete_value("suite:provider_suspended")
        self.addCleanup(frappe.cache.delete_value, "suite:provider_suspended")
        frappe.local.request_ip = "127.0.0.1"
        set_request(path="/random")
        frappe.local.response = frappe._dict()
        frappe.local.cookie_manager = CookieManager()
        frappe.local.login_manager = LoginManager()

    def test_the_suspension_suite_cloud_reports_refuses_logins_and_requests(self):
        self.assertFalse(mail.provider_health()["suspended"])

        client = SuiteCloudClient("https://cloud.example.test", "key", "secret")
        refusal = _frappe_error(403, "TenantSuspendedError", "Suspended")
        with (
            patch.object(client.session, "request", return_value=refusal),
            self.assertRaises(frappe.PermissionError),
        ):
            client.call("tenant.ping")

        with self.assertRaisesRegex(frappe.AuthenticationError, "suspended") as login:
            frappe.local.login_manager.login_as(USER)

        with self.assertRaisesRegex(frappe.PermissionError, "suspended") as request:
            require_access(USER)

        for raised in (login, request):
            self.assertNotIn("Suite Cloud", str(raised.exception))


class TestUnreachableSuiteCloud(IntegrationTestCase):
    """The site has Suite Cloud but cannot reach it: the local gates and logins still work."""

    USER = "lost-secret@example.test"
    PASSWORD = "a-strong-password-9"

    def setUp(self):
        self.enterContext(patch.object(frappe.db, "commit"))
        super().setUp()
        frappe.db.savepoint("unreachable_suite_cloud_test")
        self.addCleanup(frappe.db.rollback, save_point="unreachable_suite_cloud_test")
        self.addCleanup(frappe.set_user, frappe.session.user)
        self.addCleanup(frappe.local.request_cache.clear)
        self.addCleanup(frappe.clear_messages)
        self.addCleanup(frappe.form_dict.pop, "usr", None)
        self.addCleanup(frappe.form_dict.pop, "pwd", None)
        for key in ("suite:provider_suspended", "suite:provider_health", "suite:provider_health_attempt"):
            frappe.cache.delete_value(key)
            self.addCleanup(frappe.cache.delete_value, key)

        self.make_user()
        frappe.clear_messages()

    def make_user(self):
        frappe.local.request_ip = "127.0.0.1"
        set_request(path="/random")
        frappe.local.response = frappe._dict()
        frappe.local.cookie_manager = CookieManager()
        frappe.local.login_manager = LoginManager()
        self.user = self.insert_user(self.USER)
        self.enterContext(patch("requests.Session.request", side_effect=requests.ConnectionError))
        self.enterContext(patch.dict(frappe.local.conf, SUITE_CLOUD))
        frappe.local.request_cache.clear()

    def insert_user(self, email, enabled=1):
        """A user as a site makes them: Frappe 17 gives new users a random ID, not their email."""
        user = frappe.get_doc(
            doctype="User", email=email, first_name="Lost", enabled=enabled, send_welcome_email=0
        )
        user.flags.random_id = True
        user.insert(ignore_permissions=True)
        update_password(user.name, self.PASSWORD)
        return user.name

    def log_in(self, usr=None):
        frappe.form_dict.update(usr=usr or self.USER, pwd=self.PASSWORD)
        frappe.local.login_manager.login()

    def test_the_right_password_still_logs_in(self):
        self.log_in()

        self.assertEqual(frappe.session.user, self.user)

    def test_a_reused_business_address_logs_in_as_its_current_holder(self):
        address = "lost-secret@business.test"
        self.insert_user(address, enabled=0)
        frappe.db.set_value("User Settings", {"user": self.user}, "username", address)

        self.log_in(address)

        self.assertEqual(frappe.session.user, self.user)

    def test_a_suspended_site_refuses_logins_and_requests(self):
        frappe.cache.set_value("suite:provider_suspended", True)

        with self.assertRaisesRegex(frappe.AuthenticationError, "suspended"):
            self.log_in()

        with self.assertRaisesRegex(frappe.PermissionError, "suspended"):
            require_access(self.user)

    def test_a_user_who_must_change_their_password_stays_gated(self):
        write_account_state(
            self.user, must_change_password=1, temporary_expires_at=add_to_date(now_datetime(), hours=1)
        )

        with self.assertRaises(PasswordChangeRequired):
            require_access(self.user, method="suite.drive.http.routes.node_children")

    def test_an_expired_temporary_password_does_not_get_in(self):
        write_account_state(
            self.user, must_change_password=1, temporary_expires_at=add_to_date(now_datetime(), hours=-1)
        )

        with self.assertRaisesRegex(frappe.AuthenticationError, "expired"):
            self.log_in()

    def test_disabling_a_user_fails_rather_than_leaving_the_mailbox_unlocked(self):
        frappe.set_user("Administrator")
        user = frappe.get_doc("User", self.user)
        user.enabled = 0

        with (
            patch("suite.mail.events.is_jmap_configured", return_value=True),
            patch("suite.mail.directory.get_account_email", return_value=self.USER),
            self.assertRaises(MailroomUnavailableError),
        ):
            user.save(ignore_permissions=True)

    def test_the_health_ping_leaves_no_message_for_the_user(self):
        self.assertTrue(health.status(refresh=True)["stale"])

        self.assertEqual(frappe.get_message_log(), [])
        self.assertFalse(frappe.flags.mute_messages)

    def test_doctype_gate_uses_real_module_lookup_without_stray_messages(self):
        frappe.set_user(self.user)
        set_request(path="/api/resource/NoSuchDocType/x", method="GET")
        access.authenticated_request()
        self.assertEqual(frappe.get_message_log(), [])

        with self.assertRaises(AccountSetupRequired):
            set_request(path="/api/v2/document/Mail Message/m1", method="GET")
            access.authenticated_request()
