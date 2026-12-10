"""The Playwright helpers make users and skip permission checks, so a production site refuses every one."""

import ast
import inspect
import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import frappe
import frappe.config
from frappe.tests.test_api import FrappeAPITestCase

SUITE_ROOT = Path(__file__).resolve().parents[1]
TEST_WHITELIST = "whitelist_for_tests"
HELPER_MODULES = {"drive.e2e_api", "meet.api.test_helpers", "writer.content.e2e_api"}
REFUSAL = "Test endpoints are only available"


def uses_test_whitelist(source: str) -> bool:
    for node in ast.walk(ast.parse(source)):
        if TEST_WHITELIST in {getattr(node, key, None) for key in ("id", "attr", "name")}:
            return True

    return False


def helper_modules() -> list[str]:
    modules: list[str] = []
    for path in sorted(SUITE_ROOT.rglob("*.py")):
        source = path.read_text()
        if TEST_WHITELIST in source and uses_test_whitelist(source):
            modules.append(".".join(path.relative_to(SUITE_ROOT.parent).with_suffix("").parts))

    return modules


def helper_methods(module_name: str) -> list[str]:
    methods: list[str] = []
    for name, function in inspect.getmembers(frappe.get_module(module_name), inspect.isfunction):
        if function in frappe.whitelisted and function.__module__ == module_name:
            methods.append(f"{module_name}.{name}")

    return methods


@contextmanager
def production_server() -> Iterator[None]:
    read_site_config = frappe.config.get_site_config

    def site_config(*args, **kwargs):
        config = read_site_config(*args, **kwargs)
        config.allow_tests = True
        return config

    with (
        patch.object(frappe, "in_test", False),
        patch.object(frappe, "_dev_server", 0),
        patch.object(frappe.config, "get_site_config", site_config),
        patch.dict(os.environ),
    ):
        os.environ.pop("CI", None)
        yield


class TestE2EHelpers(FrappeAPITestCase):
    def test_a_production_server_refuses_every_helper_even_with_allow_tests_set(self):
        sid = self.sid
        found: set[str] = set()
        methods: list[str] = []
        for module_name in helper_modules():
            _app, module_path = module_name.split(".", 1)
            found.add(module_path)
            module_methods = helper_methods(module_name)
            self.assertTrue(module_methods, f"{module_name} has no whitelisted helpers")
            methods += module_methods

        self.assertLessEqual(HELPER_MODULES, found)

        for method in methods:
            with self.subTest(method), production_server():
                response = self.post(self.method(method), {"sid": sid})

                self.assertEqual(response.status_code, 417)
                self.assertIn(REFUSAL, response.get_data(as_text=True))
