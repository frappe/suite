# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import random
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import set_request

from suite.mail.api import account
from suite.mail.patches import add_signup_target_rate_limits
from suite.tests.utils import ABSENT, restore_local


class TestSignupTargetRateLimits(IntegrationTestCase):
    """Codes and reset links are counted per address or request as well as per IP, so a caller
    spreading requests over many IPs still cannot mail one address or guess one code without end."""

    def setUp(self):
        add_signup_target_rate_limits.execute()
        self.addCleanup(frappe.cache.delete_value, "rate_limits")
        self.enterContext(patch.dict(frappe.conf, {"developer_mode": 0}))
        kept = {name: getattr(frappe.local, name, ABSENT) for name in ("request", "form_dict", "request_ip")}
        for name, value in kept.items():
            self.addCleanup(restore_local, name, value)
        frappe.set_user("Guest")
        self.addCleanup(frappe.set_user, "Administrator")

    def _admitted(self, method, **params) -> bool:
        set_request(method="POST", path="/api/method/" + method.__name__)
        frappe.local.form_dict = frappe._dict(params)
        frappe.local.request_ip = ".".join(str(random.randint(1, 254)) for _ in range(4))
        try:
            method(**params)
        except frappe.RateLimitExceededError:
            return False
        except frappe.ValidationError, frappe.DoesNotExistError:
            pass
        return True

    def test_each_address_or_request_has_its_own_limit_across_ips(self):
        cases = (
            (account.signup, "email", {"username": "someone", "domain": "nowhere.test"}, 3),
            (account.resend_otp, "account_request", {}, 3),
            (account.verify_otp, "account_request", {"otp": "000000"}, 5),
            (account.send_reset_password_link, "user", {}, 3),
        )
        for method, target, params, limit in cases:
            with self.subTest(method=method.__name__):
                first, second = (f"{frappe.generate_hash(length=12)}@backup.test" for _ in range(2))

                admitted = [self._admitted(method, **params, **{target: first}) for _ in range(limit + 1)]

                self.assertEqual(admitted, [True] * limit + [False])
                self.assertTrue(self._admitted(method, **params, **{target: second}))
