import frappe
from frappe.core.api.file import create_new_folder

from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit


def after_install() -> None:
    from suite.mail import account_import

    add_rate_limits()
    create_new_folder("Frappe Mail", "Home")
    generate_jmap_push_keys()
    account_import.fetch_tool()


def after_migrate() -> None:
    pass


TARGET_RATE_LIMITS = [
    {
        "method_path": "suite.mail.api.account.signup",
        "key": "email",
        "ip_based": False,
        "limit": 3,
        "seconds": 60 * 60,
    },
    {
        "method_path": "suite.mail.api.account.resend_otp",
        "key": "account_request",
        "ip_based": False,
        "limit": 3,
        "seconds": 60 * 60,
    },
    {
        "method_path": "suite.mail.api.account.verify_otp",
        "key": "account_request",
        "ip_based": False,
        "limit": 5,
        "seconds": 60 * 60,
    },
    {
        "method_path": "suite.mail.api.account.send_reset_password_link",
        "key": "user",
        "ip_based": False,
        "limit": 3,
        "seconds": 60 * 60,
    },
]

ACCOUNT_IMPORT_RATE_LIMITS = [
    {
        "method_path": f"suite.mail.http.account_imports.{handler}",
        "ip_based": False,
        "limit": limit,
        "seconds": 60 * 60,
    }
    for handler, limit in (
        ("start_account_import", 10),
        ("resume_account_import", 10),
        ("begin_account_import_sign_in", 10),
        ("open_account_import_upload", 20),
        ("upload_account_import_chunk", 2000),
    )
]

ACCOUNT_EXPORT_RATE_LIMITS = [
    {
        "method_path": "suite.mail.http.account_exports.start_account_export",
        "ip_based": False,
        "limit": 10,
        "seconds": 60 * 60,
    }
]

RATE_LIMITS = [
    *TARGET_RATE_LIMITS,
    *ACCOUNT_IMPORT_RATE_LIMITS,
    *ACCOUNT_EXPORT_RATE_LIMITS,
    {"method_path": "suite.mail.api.account.validate_email_assigned", "limit": 20, "seconds": 60},
    {
        "method_path": "suite.mail.api.account.validate_email_assigned",
        "limit": 100,
        "seconds": 60 * 60,
    },
    {"method_path": "suite.mail.api.account.signup", "limit": 5, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.account.resend_otp", "limit": 5, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.account.verify_otp", "limit": 10, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.account.get_account_request", "limit": 60, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.account.get_account_setup_options", "limit": 20, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.account.create_account", "limit": 10, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.account.send_reset_password_link", "limit": 5, "seconds": 60 * 60},
    {
        "method_path": "suite.mail.api.account.get_user_for_reset_password_key",
        "limit": 20,
        "seconds": 60 * 60,
    },
    {"method_path": "suite.mail.api.auth.validate", "limit": 60, "seconds": 60},
    {"method_path": "suite.mail.api.admin.add_domain", "limit": 20, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.admin.add_member", "limit": 60, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.admin.add_group", "limit": 60, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.admin.add_mailing_list", "limit": 60, "seconds": 60 * 60},
    {"method_path": "suite.mail.api.admin.change_member_password", "limit": 10, "seconds": 60 * 60},
    {
        "method_path": "suite.mail.api.jmap.push_notification",
        "key": "user",
        "limit": 300,
        "seconds": 60,
    },
    {"method_path": "suite.mail.api.inbound.fetch_blob", "limit": 120, "seconds": 60},
    {"method_path": "suite.mail.api.inbound.pull", "limit": 10, "seconds": 60},
    {"method_path": "suite.mail.api.inbound.pull_raw", "limit": 10, "seconds": 60},
    {"method_path": "suite.mail.api.mail.upload_file", "limit": 120, "seconds": 60},
    {"method_path": "suite.mail.api.mail.attach_drive_files", "limit": 60, "seconds": 60},
    {
        "method_path": "suite.mail.api.mail.fetch_attachments_as_zip",
        "ip_based": False,
        "limit": 30,
        "seconds": 60,
    },
    {"method_path": "suite.mail.api.outbound.upload_attachment", "limit": 60, "seconds": 60},
    {"method_path": "suite.mail.api.outbound.send", "limit": 200, "seconds": 60},
    {"method_path": "suite.mail.api.outbound.send_raw", "limit": 200, "seconds": 60},
    {
        "method_path": "suite.mail.api.outbound.send",
        "key": "priority",
        "value": "Low",
        "limit": 100,
        "seconds": 60,
    },
    {
        "method_path": "suite.mail.api.outbound.send",
        "key": "priority",
        "value": "Normal",
        "limit": 50,
        "seconds": 60,
    },
    {
        "method_path": "suite.mail.api.outbound.send",
        "key": "priority",
        "value": "High",
        "limit": 10,
        "seconds": 60,
    },
    {
        "method_path": "suite.mail.api.outbound.send_raw",
        "key": "priority",
        "value": "Low",
        "limit": 100,
        "seconds": 60,
    },
    {
        "method_path": "suite.mail.api.outbound.send_raw",
        "key": "priority",
        "value": "Normal",
        "limit": 50,
        "seconds": 60,
    },
    {
        "method_path": "suite.mail.api.outbound.send_raw",
        "key": "priority",
        "value": "High",
        "limit": 10,
        "seconds": 60,
    },
    {"method_path": "suite.mail.api.spamd.scan", "limit": 60, "seconds": 60},
    {"method_path": "suite.mail.api.spamd.get_spam_score", "limit": 60, "seconds": 60},
]


def add_rate_limits() -> None:
    """Add the rate limits in `RATE_LIMITS`."""

    for rl in RATE_LIMITS:
        create_rate_limit(**rl)


def generate_jmap_push_keys() -> None:
    """Generates new JMAP push subscription encryption keys and saves them in Mail Settings."""

    settings = frappe.get_single("Mail Settings")
    if not settings.jmap_push_p256dh or not settings.jmap_push_private_key or not settings.jmap_push_auth:
        settings._generate_jmap_push_keys()
