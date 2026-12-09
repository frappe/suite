# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint


class RateLimit(Document):
    def validate(self) -> None:
        self.validate_method_path()
        self.validate_value()
        self.validate_methods()
        self.validate_allowed_and_blocked_ips()

    def on_update(self) -> None:
        self.clear_cache()

    def on_trash(self) -> None:
        self.clear_cache()

    def validate_method_path(self) -> None:
        """Validate the method has the dynamic rate limit decorator"""

        fn = frappe.get_attr(self.method_path)
        if not getattr(fn, "_is_dynamic_rate_limited", False):
            frappe.throw(
                _(
                    "The method {method} is missing the required {decorator} decorator. "
                    "Please add it to enforce dynamic rate limiting."
                ).format(
                    decorator="<code>@dynamic_rate_limit</code>", method=f"<code>{self.method_path}</code>"
                )
            )

    def validate_value(self) -> None:
        """Validate that a value-scoped limit also defines a key to read it from"""

        if self.value and not self.key_:
            frappe.throw(
                _("{0} is required when {1} is set.").format(frappe.bold(_("Key")), frappe.bold(_("Value")))
            )

    def validate_methods(self) -> None:
        """Validate methods"""

        methods = []
        if self.methods:
            for method in self.methods.split("\n"):
                if method and method not in methods:
                    methods.append(method)
        self.methods = "\n".join(methods)

    def validate_allowed_and_blocked_ips(self) -> None:
        """Validate allowed and blocked IPs"""

        allowed_and_blocked_ips = []
        for ip_type in ["allowed_ips", "blocked_ips"]:
            ips = []
            if getattr(self, ip_type):
                for ip in getattr(self, ip_type).split("\n"):
                    if ip and ip not in ips:
                        if ip in allowed_and_blocked_ips:
                            frappe.throw(_("{0} cannot be both allowed and blocked.").format(frappe.bold(ip)))
                        ips.append(ip)
                        allowed_and_blocked_ips.append(ip)
            setattr(self, ip_type, "\n".join(ips))

    def clear_cache(self) -> None:
        """Clear cache for the rate limit"""

        frappe.cache.hdel("rate_limits", self.method_path)


def create_rate_limit(
    method_path: str,
    limit: int = 5,
    seconds: int = 86_400,
    key: str | None = None,
    value: str | None = None,
    ip_based: bool = True,
    methods: str = "ALL",
    ignore_in_developer_mode: bool = True,
) -> RateLimit:
    """Create a Rate Limit document, or return the one that already holds the same limit.

    Install hooks call this for their default limits, and an install that failed after they ran
    leaves those rows behind. Creating a limit with a key and value again would trip the
    `unique_rate_limit` index and fail every retry. A limit without them would be added twice
    instead, because the index treats NULLs as distinct, so this lookup, not the index, is what
    stops that duplicate. The lookup matches the index columns and reads an empty key or value as
    not set. An existing row is returned as it is, so a limit a System Manager has since raised or
    lowered is kept."""

    if existing := frappe.db.get_value(
        "Rate Limit",
        {
            "method_path": method_path,
            "key_": key or ["is", "not set"],
            "value": value or ["is", "not set"],
            "ip_based": cint(ip_based),
            "seconds": seconds,
        },
    ):
        return frappe.get_doc("Rate Limit", existing)

    doc = frappe.new_doc("Rate Limit")
    doc.enabled = 1
    doc.ignore_in_developer_mode = cint(ignore_in_developer_mode)
    doc.method_path = method_path
    doc.methods = methods
    doc.key_ = key
    doc.value = value
    doc.limit = limit
    doc.seconds = seconds
    doc.ip_based = cint(ip_based)
    doc.insert(ignore_permissions=True)
    return doc


def get_rate_limits(method_path: str) -> list:
    """Returns the rate limits for the method path."""

    def generator() -> list:
        RATE_LIMIT = frappe.qb.DocType("Rate Limit")
        rate_limits = (
            frappe.qb.from_(RATE_LIMIT)
            .select(
                RATE_LIMIT.ignore_in_developer_mode,
                RATE_LIMIT.key_.as_("key"),
                RATE_LIMIT.value,
                RATE_LIMIT.limit,
                RATE_LIMIT.seconds,
                RATE_LIMIT.methods,
                RATE_LIMIT.ip_based,
                RATE_LIMIT.allowed_ips,
                RATE_LIMIT.blocked_ips,
            )
            .where((RATE_LIMIT.enabled == 1) & (RATE_LIMIT.method_path == method_path))
        ).run(as_dict=True)

        if not rate_limits:
            return []

        for rl in rate_limits:
            rl["ignore_in_developer_mode"] = bool(rl["ignore_in_developer_mode"])
            rl["methods"] = rl["methods"].split("\n")
            rl["ip_based"] = bool(rl["ip_based"])

            if len(rl["methods"]) == 1 and rl["methods"][0] == "ALL":
                rl["methods"] = "ALL"

            rl["allowed_ips"] = rl["allowed_ips"].split("\n") if rl["allowed_ips"] else []
            rl["blocked_ips"] = rl["blocked_ips"].split("\n") if rl["blocked_ips"] else []

        return rate_limits

    return frappe.cache.hget("rate_limits", method_path, generator)


def on_doctype_update() -> None:
    frappe.db.add_unique(
        "Rate Limit",
        ["method_path", "key_", "value", "ip_based", "seconds"],
        constraint_name="unique_rate_limit",
    )
