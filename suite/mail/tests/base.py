# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import itertools
import secrets
import time
import unittest
from contextlib import contextmanager
from urllib.parse import urljoin

import frappe
import requests
from frappe.core.doctype.file.file import File
from frappe.tests import IntegrationTestCase

from suite.mail.jmap import SuiteJMAPClient
from suite.mail.utils import get_config, is_jmap_server_configured
from suite.suite_core.utils import is_suite_cloud_configured, uses_suite_cloud_fake

_RUN_ID = secrets.token_hex(3)
_counter = itertools.count(1)

_stalwart_probe: bool | None = None


def unique_name(prefix: str = "user") -> str:
    """Returns a name that is unique across runs, e.g. ``t1a2b3c-user-1``."""

    return f"t{_RUN_ID}-{prefix}-{next(_counter)}"


def clear_mail_caches() -> None:
    """Drops every cache through which a test could see a stale Stalwart config or session."""

    frappe.local.request_cache.clear()
    frappe.cache.delete_value("jmap:sessions")

    from suite.mail import directory

    directory.clear_mailing_list_index()


def _stalwart_available() -> bool:
    """Whether a Stalwart server is configured and reachable (probed once per run).

    Not configured means skip: developers without Stalwart still get a green run. Configured but
    unreachable raises instead - config declares intent, and silent skips would let CI pass while
    testing nothing.
    """

    global _stalwart_probe
    if _stalwart_probe is None:
        if not (is_suite_cloud_configured() and is_jmap_server_configured()):
            _stalwart_probe = False
        else:
            server_url, verify_ssl = get_config(("server_url", "verify_ssl"))
            try:
                requests.get(urljoin(server_url, "/.well-known/jmap"), timeout=5, verify=bool(verify_ssl))
            except requests.RequestException as e:
                raise RuntimeError(f"Stalwart is configured at {server_url} but not reachable: {e}") from e
            _stalwart_probe = True

    return _stalwart_probe


class StalwartIntegrationTestCase(IntegrationTestCase):
    """Base class for tests that run against a live Stalwart server.

    Provides factories that provision domains, members, groups, mailing lists, and roles through
    the same admin APIs the dashboard uses, with unique-per-run names and best-effort Stalwart
    cleanup at class teardown. Skips the whole class when Stalwart is not configured.
    """

    @classmethod
    def setUpClass(cls) -> None:
        if not _stalwart_available():
            raise unittest.SkipTest("Stalwart is not configured for this site.")

        super().setUpClass()
        clear_mail_caches()

        cls._stalwart_cleanups = []
        cls.addClassCleanup(cls._run_stalwart_cleanups)

        cls.domain = cls.create_domain()

    @classmethod
    def _run_stalwart_cleanups(cls) -> None:
        for cleanup in reversed(cls._stalwart_cleanups):
            try:
                cleanup()
            except Exception:
                pass
        clear_mail_caches()

    @staticmethod
    def require_mailroom() -> None:
        """Skips what only Mailroom does on the mail server: the local stand-in keeps aliases,
        groups, mailing lists and whether an address receives to itself."""

        if uses_suite_cloud_fake():
            raise unittest.SkipTest("Needs a real Mailroom.")

    @staticmethod
    def wait_until(condition, timeout: float = 30, interval: float = 0.5, message: str | None = None):
        """Polls ``condition`` until it returns a truthy value (Stalwart indexes asynchronously)."""

        deadline = time.monotonic() + timeout
        while True:
            result = condition()
            if result:
                return result
            if time.monotonic() >= deadline:
                raise AssertionError(message or "Condition was not met within the timeout.")
            time.sleep(interval)

    @classmethod
    @contextmanager
    def mail_settings(cls, **overrides):
        """Temporarily changes Mail Settings, keeping get_config's request cache honest.

        Committed, so another process that refills the shared document cache reads the change.
        """

        with cls.change_settings("Mail Settings", commit=True, **overrides):
            frappe.local.request_cache.clear()
            try:
                yield
            finally:
                frappe.local.request_cache.clear()

    @classmethod
    def get_user_jmap_client(cls, user: str) -> SuiteJMAPClient:
        """Returns a per-user JMAP client (username + app password from User Settings)."""

        from suite.mail.jmap import get_jmap_client

        return get_jmap_client(user, ignore_permissions=True)

    @staticmethod
    def get_app_password(user: str) -> str:
        """Returns the user's decrypted Stalwart app password."""

        return frappe.get_doc("User Settings", {"user": user}).get_password("app_password")

    @staticmethod
    def stalwart_auth_ok(username: str, password: str) -> bool:
        """Whether ``username``/``password`` can open a JMAP session directly on Stalwart."""

        server_url, verify_ssl = get_config(("server_url", "verify_ssl"))
        response = requests.get(
            urljoin(server_url, "/.well-known/jmap"),
            auth=(username, password),
            timeout=10,
            verify=bool(verify_ssl),
        )
        return response.status_code == 200

    @staticmethod
    def personal_account(member: frappe._dict) -> str:
        """Returns the member's personal JMAP account id."""

        from suite.mail.doctype.user_account.user_account import get_user_personal_jmap_account

        return get_user_personal_jmap_account(member.email, raise_exception=True)

    @classmethod
    def deliver_mail(cls, sender: frappe._dict, recipient: frappe._dict, subject: str | None = None) -> dict:
        """Sends a mail and waits until it lands in the recipient's inbox, returning the thread row."""

        subject = subject or f"Delivered {unique_name('subject')}"
        result = cls.send_mail(sender, recipient.email, subject=subject)
        assert result["status"] == "Submitted", result.get("error")

        def find_thread():
            return next((t for t in cls.get_inbox_threads(recipient) if t["subject"] == subject), None)

        return cls.wait_until(
            find_thread, timeout=60, message=f"Mail '{subject}' did not reach {recipient.email}."
        )

    @classmethod
    def disable_screening(cls, member: frappe._dict) -> None:
        """Turns off screening on the member's personal account so inbound mail hits the inbox.

        Personal accounts enable screening by default, which diverts mail from unknown senders
        into the Screening folder - tests asserting inbox delivery must opt out first.
        """

        from suite.mail.doctype.user_account.user_account import get_user_personal_jmap_account

        with cls.set_user(member.email):
            account = get_user_personal_jmap_account(member.email, raise_exception=True)
            doc = frappe.get_doc("JMAP Account", account)
            if doc.enable_screening:
                doc.enable_screening = 0
                doc.save(ignore_permissions=True)

    @classmethod
    def conversation_messages(cls, member: frappe._dict, row: dict, account: str | None = None) -> list[dict]:
        """The messages of a list row's conversation, oldest first, read in full as the conversation
        view reads them: a row carries none of its messages."""

        from suite.mail import conversations
        from suite.mail.api.mail import serialize_mail
        from suite.mail.doctype.mail_message.mail_message import get_messages

        with cls.set_user(member.email):
            account = account or cls.personal_account(member)
            ids = [m["id"] for m in conversations.read_threads(account, [row["thread_id"]])]
            return [serialize_mail(m) for m in get_messages(account, ids)]

    @classmethod
    def row_message(cls, member: frappe._dict, row: dict, account: str | None = None) -> dict:
        """The message a list row stands for, read in full."""

        return next(m for m in cls.conversation_messages(member, row, account) if m["id"] == row["id"])

    @classmethod
    def get_inbox_threads(cls, member: frappe._dict) -> list[dict]:
        """Returns the member's inbox threads, acting as the member."""

        from suite.mail.api.mail import get_threads
        from suite.mail.doctype.user_account.user_account import get_user_personal_jmap_account
        from suite.mail.jmap import get_mailbox_id_by_role

        with cls.set_user(member.email):
            account = get_user_personal_jmap_account(member.email, raise_exception=True)
            inbox = get_mailbox_id_by_role(account, "inbox", raise_exception=True)
            threads = get_threads(account, inbox, limit=20)["rows"]
            return threads

    @classmethod
    def send_mail(
        cls,
        sender: frappe._dict,
        to: str | list[str],
        subject: str | None = None,
        html_body: str = "<p>Integration test mail.</p>",
        **kwargs,
    ) -> dict:
        """Sends a mail from ``sender`` (a create_member result) and returns create_mail's result."""

        from suite.mail.api.mail import create_mail
        from suite.mail.doctype.user_account.user_account import get_user_personal_jmap_account

        recipients = [to] if isinstance(to, str) else list(to)
        with cls.set_user(sender.email):
            account = get_user_personal_jmap_account(sender.email, raise_exception=True)
            return create_mail(
                account=account,
                from_email=sender.email,
                to=[{"email": email} for email in recipients],
                cc=kwargs.pop("cc", []),
                bcc=kwargs.pop("bcc", []),
                subject=subject or f"Test mail {unique_name('subject')}",
                html_body=html_body,
                **kwargs,
            )

    @classmethod
    def create_file(cls, owner: frappe._dict, file_name: str, content: str | bytes) -> File:
        """Saves a private file as ``owner``, the only user who may then attach it."""

        with cls.set_user(owner.email):
            return frappe.get_doc(
                {"doctype": "File", "file_name": file_name, "content": content, "is_private": 1}
            ).insert(ignore_permissions=True)

    @classmethod
    def create_domain(cls, name: str | None = None) -> str:
        """Creates a domain on Stalwart and returns its name."""

        from suite.mail.api.admin import add_domain, verify_domain

        name = name or f"{unique_name('dom')}.example.test"
        with cls.set_user("Administrator"):
            domain_id = add_domain(name, description="Integration test domain")
            verify_domain(domain_id)

        def cleanup(domain_id=domain_id):
            from suite.mail.api.admin import delete_domain

            with cls.set_user("Administrator"):
                delete_domain(domain_id)

        cls._stalwart_cleanups.append(cleanup)
        return name

    @classmethod
    def create_member(
        cls,
        *,
        domain: str | None = None,
        is_admin: bool = False,
        send_invite: bool = False,
        first_name: str = "Test",
        last_name: str | None = "Member",
        password: str | None = None,
        **kwargs,
    ) -> frappe._dict:
        """Provisions a member end-to-end through the admin API and returns its details.

        With ``send_invite`` the account is completed the way an invited user would - via the
        request key as Guest - otherwise it is force-created like the dashboard's non-invite path,
        and its user replaces the temporary password with ``password``.
        """

        from suite.mail.account_lifecycle import complete_password_change
        from suite.mail.api.account import create_account as complete_signup
        from suite.mail.api.admin import add_member

        domain = domain or cls.domain
        username = unique_name("admin" if is_admin else "user")
        email = f"{username}@{domain}"
        password = password or f"Tst@{secrets.token_hex(8)}"
        backup_email = kwargs.pop("backup_email", f"{username}@backup.example.test")

        with cls.set_user("Administrator"):
            add_member(
                username=username,
                domain=domain,
                is_admin=is_admin,
                send_invite=send_invite,
                backup_email=backup_email,
                first_name=first_name,
                last_name=last_name,
                password=None if send_invite else password,
                **kwargs,
            )

        cls._stalwart_cleanups.append(lambda email=email: _delete_stalwart_account(email))

        request = frappe.get_last_doc("Mail Account Request", {"account": email})
        if send_invite:
            with cls.set_user("Guest"):
                complete_signup(request.request_key, first_name, last_name, password)
        else:
            complete_password_change(request.suite_user, password)

        return frappe._dict(
            user=email,
            email=email,
            username=username,
            domain=domain,
            password=password,
            backup_email=backup_email,
            account_request=request.name,
            request_key=request.request_key,
        )

    @classmethod
    def create_group(cls, domain: str | None = None, description: str | None = None, **kwargs) -> str:
        """Creates a group on Stalwart and returns its id."""

        from suite.mail.api.admin import add_group

        name = unique_name("group")
        with cls.set_user("Administrator"):
            group_id = add_group(
                name=name,
                domain=domain or cls.domain,
                description=description or f"Test group {name}",
                **kwargs,
            )

        cls._stalwart_cleanups.append(lambda group_id=group_id: _delete_directory("groups", group_id))
        return group_id

    @classmethod
    def create_mailing_list(cls, domain: str | None = None, description: str | None = None) -> str:
        """Creates a mailing list on Stalwart and returns its id."""

        from suite.mail.api.admin import add_mailing_list

        name = unique_name("list")
        with cls.set_user("Administrator"):
            list_id = add_mailing_list(
                name=name,
                domain=domain or cls.domain,
                description=description or f"Test list {name}",
            )

        cls._stalwart_cleanups.append(lambda list_id=list_id: _delete_directory("mailing_lists", list_id))
        return list_id


def _delete_stalwart_account(email: str) -> None:
    """Removes the account behind a test member; the User is the account's owner here."""

    from suite.mail.directory import delete_account

    delete_account(email)


def _delete_directory(kind: str, email: str) -> None:
    from suite.mail.api import admin

    with _admin_session():
        if kind == "groups":
            admin.delete_groups([email])
        else:
            admin.delete_mailing_lists([email])


@contextmanager
def _admin_session():
    user = frappe.session.user
    frappe.set_user("Administrator")
    try:
        yield
    finally:
        frappe.set_user(user)
