"""Every tenant API method the mail app calls is one that Mailroom or Suite Cloud has."""

import unittest
from fnmatch import fnmatchcase

from suite.mail.tenant_client import verb_for
from suite.mail.tests import tenant_apis
from suite.mail.tests.fake_suite_cloud import TENANT_APIS, FakeSuiteCloud

RECORDED = {method for methods in TENANT_APIS.values() for method in methods}
HOW_TO_RECORD = (
    "With a fake that answers each new method, and Mailroom and Suite Cloud checked out beside "
    "Suite, run `bench execute suite.mail.tests.tenant_apis.record`."
)


class TestTheTenantApiMethodsTheMailAppCalls(unittest.TestCase):
    def test_the_code_names_exactly_the_recorded_methods(self) -> None:
        named = tenant_apis.find_named_methods()
        unrecorded = sorted(n for n in named if not any(fnmatchcase(method, n) for method in RECORDED))
        unnamed = sorted(method for method in RECORDED if not any(fnmatchcase(method, n) for n in named))
        vague = sorted(name for name in named if name.endswith("*"))

        self.assertEqual(vague, [], "Name the method itself where it is called, so that it can be checked.")
        self.assertEqual(unrecorded, [], f"Suite calls methods that are not in the record. {HOW_TO_RECORD}")
        self.assertEqual(unnamed, [], f"The record holds methods that Suite no longer calls. {HOW_TO_RECORD}")

    def test_each_method_is_sent_with_the_verb_it_answers(self) -> None:
        for service, methods in TENANT_APIS.items():
            for method, definition in methods.items():
                with self.subTest(f"{service} {method}"):
                    self.assertEqual(verb_for(method), definition["verb"])

    def test_the_fake_refuses_what_the_service_would(self) -> None:
        refused = (
            ("mailroom", "tenant.get_mail_settings", {}, "mailroom has no"),
            ("suite_cloud", "mail.domains.list_domains", {}, "suite_cloud has no"),
            ("mailroom", "mail.domains.set_catch_all", {"domain": "acme.test"}, "mailroom has no"),
            ("mailroom", "mail.domains.get_domain", {"domain": None}, "needs"),
            ("mailroom", "mail.groups.update_group", {"email": "g@acme.test", "color": "red"}, "takes no"),
        )
        for service, method, params, reason in refused:
            with self.subTest(f"{service} {method} {params}"):
                with self.assertRaisesRegex(AssertionError, reason):
                    FakeSuiteCloud().call(service, method, **params)

    def test_the_record_is_what_the_services_checked_out_beside_suite_define(self) -> None:
        built = {service: tenant_apis.build(service) for service in TENANT_APIS}
        checked_out = {service: methods for service, methods in built.items() if methods is not None}
        if not checked_out:
            self.skipTest("Neither Mailroom nor Suite Cloud is checked out beside Suite.")
        for service, defined in checked_out.items():
            recorded = TENANT_APIS[service]
            changed = {
                method: {"recorded": recorded.get(method), "defined": defined.get(method)}
                for method in recorded.keys() | defined.keys()
                if recorded.get(method) != defined.get(method)
            }
            with self.subTest(service):
                self.assertEqual(changed, {}, HOW_TO_RECORD)
