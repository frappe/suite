# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json
from contextlib import ExitStack
from datetime import UTC, datetime
from functools import cached_property
from urllib.parse import urljoin
from uuid import uuid7

import frappe
import httpx
from frappe import _
from frappe.model.document import Document
from frappe.utils import validate_email_address
from jmap.auth import BasicAuth
from jmap.core.retry import RetryPolicy

from suite.mail.doctype.jmap_account.jmap_account import sync_jmap_accounts
from suite.mail.jmap import (
    DEFAULT_TIMEOUT,
    SuiteJMAPClient,
    clear_jmap_session,
    get_cached_session,
    store_cached_session,
    translated_errors,
)
from suite.mail.utils import get_config
from suite.mail.utils.dt import normalize_utc_z
from suite.utils.permissions import OwnerFromUser


class UserSettings(OwnerFromUser, Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        app_password: DF.Password | None
        backup_email: DF.Data | None
        disable_push_subscriptions: DF.Check
        group_by_date: DF.Check
        show_reading_pane: DF.Check
        undo_send_period: DF.Literal["5", "10", "20", "30"]
        user: DF.Link
        username: DF.Data | None
    # end: auto-generated types

    @property
    def server_url(self) -> str | None:
        """Returns the server URL from the configuration."""

        config = get_config()
        return config.get("server_url")

    @cached_property
    def session(self) -> dict:
        """Returns the JMAP session for the user."""

        return get_cached_session(self.user) or {}

    @property
    def session_state(self) -> str | None:
        """Returns the state of the JMAP session for the user."""

        return self.session.get("state")

    @property
    def session_last_update(self) -> str | None:
        """Returns the last update timestamp of the JMAP session for the user, in UTC ``...Z``."""

        timestamp = self.session.get("timestamp")
        if timestamp:
            return normalize_utc_z(datetime.fromtimestamp(timestamp, tz=UTC))

    @property
    def jmap_session(self) -> str:
        """Returns the JMAP session for the user as a JSON string."""

        return json.dumps(self.session, indent=4)

    @cached_property
    def client(self) -> SuiteJMAPClient | None:
        """Returns an authenticated JMAP client for the user's credentials, or None when they
        don't work. Connecting fetches a fresh session, which is cached for later requests."""

        if not (self.username and self.get_password("app_password")):
            return None

        server_url, verify_ssl = get_config(("server_url", "verify_ssl"))
        auth = BasicAuth(self.username, self.get_password("app_password"))
        connect_timeout, read_timeout = DEFAULT_TIMEOUT
        http = httpx.Client(
            follow_redirects=True,
            auth=auth,
            verify=bool(verify_ssl),
            timeout=httpx.Timeout(
                connect=connect_timeout, read=read_timeout, write=read_timeout, pool=connect_timeout
            ),
        )

        with ExitStack() as stack:
            stack.callback(http.close)
            try:
                with translated_errors():
                    client = SuiteJMAPClient.connect(
                        urljoin(server_url, "/.well-known/jmap"),
                        auth=auth,
                        http=http,
                        experimental=True,
                        retry_policy=RetryPolicy(max_attempts=1),
                    )
            except Exception:
                return None

            client.user = self.user
            store_cached_session(self.user, client.session)
            stack.pop_all()
            return client

    def autoname(self) -> None:
        self.name = str(uuid7())

    def validate(self) -> None:
        if self._backup_email_changed():
            self.validate_backup_email()
        self.validate_credentials_change()
        if not self.username or frappe.flags.in_migrate:
            return

        self.validate_jmap_settings()

    def _backup_email_changed(self, before: UserSettings | None = None) -> bool:
        before = before or self.get_doc_before_save()
        if not before:
            return True
        return (before.backup_email or "") != (self.backup_email or "")

    def validate_backup_email(self) -> None:
        """Validate and normalize the recovery address."""

        if not self.backup_email:
            self.backup_email = None
            return
        self.backup_email = self.backup_email.strip().lower()
        if any(char in self.backup_email for char in ",;") or any(
            char.isspace() for char in self.backup_email
        ):
            frappe.throw(_("Enter one valid email address."))
        validate_email_address(self.backup_email, throw=True)

    def validate_credentials_change(self) -> None:
        """Require fresh proof and keep a provisioned mail address under server control."""

        before = self.get_doc_before_save()
        if not before or self.flags.get("ignore_permissions") or frappe.flags.in_migrate:
            return
        username_changed = (before.username or None) != (self.username or None)
        backup_email_changed = (before.backup_email or "").strip().lower() != (self.backup_email or "")
        password_changed = self._app_password_changed(before)
        if not (username_changed or backup_email_changed or password_changed):
            return
        if username_changed:
            self.validate_username_change(before)
        if frappe.session.user == self.user:
            from suite.suite_core import security

            security.require_fresh_proof(frappe.session.user)

    def validate_username_change(self, before: UserSettings) -> None:
        """Refuse changing or clearing an administrator-provisioned mail address."""

        previous = (before.username or "").strip()
        if not previous:
            return
        requested = (self.username or "").strip()
        if requested == previous:
            return
        from suite import mail

        if mail.is_directory_configured():
            frappe.throw(
                _("Your Mail address is set by your administrator and cannot be changed here."),
                frappe.PermissionError,
            )

    def _app_password_changed(self, before: UserSettings) -> bool:
        value = self.get("app_password")
        if not value or self.is_dummy_password(value):
            return False
        return value != before.get_password("app_password", raise_exception=False)

    def on_update(self) -> None:
        before = self.get_doc_before_save()
        if client := self.client:
            sync_jmap_accounts(self.user, client.session.raw.get("accounts") or {})
        if before:
            self._record_credential_change(before)

    def _record_credential_change(self, before: UserSettings) -> None:
        if frappe.flags.in_migrate or frappe.flags.in_install:
            return
        actor = frappe.session.user
        if actor not in ("", "Guest", self.user) and not self.flags.get("ignore_permissions"):
            from suite.mail.utils.logger import log_admin_action

            log_admin_action("update member settings", self.user)
        old_email = (before.backup_email or "").strip().lower()
        new_email = (self.backup_email or "").strip().lower()
        if old_email == new_email:
            return
        from suite.suite_core.security import notifications

        notifications.record_event("backup_email_changed", self.user, "ok")
        notifications.notify_backup_email_changed(
            self.user, old_email or self._previous_reset_recipient(before)
        )

    def _previous_reset_recipient(self, before: UserSettings) -> str:
        """Where a reset link would have gone before this change."""

        address = (frappe.db.get_value("User", self.user, "email") or self.user).strip()
        from suite.mail.doctype.mail_account_request.mail_account_request import PLACEHOLDER_DOMAIN

        if address.endswith(f"@{PLACEHOLDER_DOMAIN}"):
            return (before.username or "").strip() or address
        return address

    @frappe.whitelist(methods=["POST"])
    def sync_accounts(self) -> None:
        """Reconcile the user's JMAP Account documents and User Account links with the JMAP server."""

        settings = self._saved_for_edit()

        client = settings.client
        if not client:
            frappe.throw(
                _(
                    "Unable to connect to the JMAP server with the provided username and app password. Please check your settings."
                )
            )

        sync_jmap_accounts(settings.user, client.session.raw.get("accounts") or {})

    def validate_jmap_settings(self) -> None:
        """Validate the JMAP settings by connecting to the JMAP server."""

        if not self.username or self.flags.skip_jmap_validation:
            return

        if not self.get_password("app_password"):
            frappe.throw(_("App Password is required to validate JMAP settings."))

        if not self.client:
            frappe.throw(
                _(
                    "Unable to connect to the JMAP server with the provided username and app password. Please check your settings."
                )
            )

    @frappe.whitelist(methods=["POST"])
    def clear_jmap_session(self) -> None:
        """Clears the JMAP session for the user."""

        clear_jmap_session(self._saved_for_edit().user)

    def _saved_for_edit(self) -> UserSettings:
        """Return the saved settings after checking write permission."""

        if self.is_new():
            frappe.throw_permission_error()

        settings = frappe.get_doc(self.doctype, self.name)
        settings.check_permission("write")
        return settings

    @frappe.whitelist()
    def show_app_password(self) -> str:
        """Returns the app password of the user."""

        frappe.only_for("Administrator")
        return self.get_password("app_password")

    def _db_set(
        self,
        update_modified: bool = True,
        commit: bool = False,
        notify: bool = False,
        **kwargs,
    ) -> None:
        """Updates the document with the given key-value pairs."""

        self.db_set(kwargs, update_modified=update_modified, notify=notify, commit=commit)
