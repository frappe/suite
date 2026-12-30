# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import base64

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint
from jmap.push import PushKeyPair

from suite.mail import mailroom
from suite.suite_core.utils import has_suite_cloud_config


class MailSettings(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        from suite.mail.doctype.account_import_oauth_client.account_import_oauth_client import (
            AccountImportOAuthClient,
        )
        from suite.mail.doctype.mail_client_configuration.mail_client_configuration import (
            MailClientConfiguration,
        )

        account_export_read_threads: DF.Int
        account_import_oauth_clients: DF.Table[AccountImportOAuthClient]
        custom_event_invites: DF.Check
        default_gravatar: DF.Literal[
            "404", "mp", "identicon", "monsterid", "wavatar", "retro", "robohash", "blank"
        ]
        enable_email_classification: DF.Check
        enable_gravatar: DF.Check
        enable_jmap_push_encryption: DF.Check
        expand_mailing_list_participants: DF.Check
        jmap_push_auth: DF.Password | None
        jmap_push_p256dh: DF.Data | None
        jmap_push_private_key: DF.Password | None
        log_file_count: DF.Int
        log_level: DF.Literal["ERROR", "WARNING", "INFO", "DEBUG"]
        log_max_file_size_mb: DF.Int
        mail_client_configurations: DF.Table[MailClientConfiguration]
        mail_connection_source: DF.Data | None
        mail_tenant: DF.Data | None
        mail_tenant_secret: DF.Password | None
        mailroom_url: DF.Data | None
        max_email_sync: DF.Int
        max_mailing_list_participants: DF.Int
        max_message_payload_size_mb: DF.Int
        max_push_notifications: DF.Int
        process_pending_emails_batch_size: DF.Int
        process_pending_emails_max_batch_size: DF.Int
        process_pending_emails_timeout: DF.Int
        account_import_read_threads: DF.Int
        account_import_write_threads: DF.Int
        scan_message_timeout: DF.Int
        server_url: DF.Data | None
        show_calendar_client_config: DF.Check
        show_mail_client_config: DF.Check
        spamd_host: DF.Data | None
        spamd_hybrid_scanning_threshold: DF.Float
        spamd_port: DF.Int
        spamd_scanning_mode: DF.Literal["Exclude Attachments", "Include Attachments", "Hybrid Approach"]
        verify_ssl: DF.Check
    # end: auto-generated types

    def onload(self) -> None:
        """The form locks the Mailroom connection on a site that Suite Cloud connects."""

        self.set_onload("has_suite_cloud_config", has_suite_cloud_config())

    def validate(self) -> None:
        if not frappe.flags.in_migrate:
            self.validate_threads()
            self.validate_account_import_oauth_clients()
            self.validate_jmap_push_subscription_keys()
            mailroom.prepare_settings(self)

    def on_update(self) -> None:
        self.clear_cache()
        frappe.clear_document_cache(self.doctype)
        if any(
            self.has_value_changed(field) for field in ("server_url", "mail_tenant", "mail_connection_source")
        ):
            from suite.api.account import forget_logged_in_users

            forget_logged_in_users()
        if self.has_value_changed("enable_email_classification"):
            self.rebuild_automation_sieves()

    def rebuild_automation_sieves(self) -> None:
        """Rebuild every account's automation Sieve script, which marks mail with its category as it
        is delivered only while mail is classified. Mail delivered before this is not touched."""

        from suite.mail.doctype.sieve_script.sieve_script import enqueue_automation_sieve_rebuilds

        accounts = frappe.get_all("JMAP Account", pluck="name")
        enqueue_automation_sieve_rebuilds(accounts, job_id_prefix="rebuild-category-sieves")

    def validate_threads(self) -> None:
        for field in (
            "account_import_read_threads",
            "account_import_write_threads",
            "account_export_read_threads",
        ):
            if cint(self.get(field)) < 1:
                frappe.throw(_("{0} must be at least 1.").format(_(self.meta.get_label(field))))

    def validate_account_import_oauth_clients(self) -> None:
        """One client for each provider. A site whose config gives it no https address is told
        so: providers send people back only to the address they were registered with."""

        from suite.mail.account_import import oauth

        providers = [row.provider for row in self.account_import_oauth_clients]
        if len(providers) != len(set(providers)):
            frappe.throw(_("Enter one account import OAuth client for each provider."))
        redirect_uri = oauth.get_redirect_uri()
        if providers and not redirect_uri.startswith("https://"):
            frappe.msgprint(
                _(
                    "People are sent back to {0} after they sign in, which is not an https address. Set host_name in this site's config to its https address, then register that address with each provider."
                ).format(redirect_uri),
                title=_("Check this site's address"),
                indicator="orange",
            )

    def validate_jmap_push_subscription_keys(self) -> None:
        """Validates site-level JMAP push subscription encryption keys."""

        p256dh = (self.jmap_push_p256dh or "").strip()
        auth = (self.get_password("jmap_push_auth") if self.jmap_push_auth else "").strip()
        private_key = (
            self.get_password("jmap_push_private_key") if self.jmap_push_private_key else ""
        ).strip()

        set_count = sum([bool(p256dh), bool(auth), bool(private_key)])
        if set_count not in (0, 3):
            frappe.throw(
                _(
                    "JMAP Push Subscription keys are incomplete. Use Actions → Generate JMAP Push Keys to regenerate them."
                )
            )

        if self.enable_jmap_push_encryption and set_count != 3:
            frappe.throw(
                _(
                    "Push encryption is enabled but the JMAP Push Subscription keys are not configured. Use Actions → Generate JMAP Push Keys to generate them, or disable Enable Push Encryption."
                )
            )

        if set_count == 0:
            return

        try:
            pair = PushKeyPair(private_key, auth)
            public_key = _unbase64(p256dh)
        except ValueError as e:
            frappe.throw(_("Invalid JMAP Push Subscription keys: {0}").format(e))

        if _unbase64(pair.keys.p256dh) != public_key:
            frappe.throw(
                _("The JMAP Push Subscription Private Key does not correspond to the P256DH public key.")
            )

    @frappe.whitelist(methods=["POST"])
    def generate_jmap_push_keys(self) -> None:
        """Generates new JMAP push subscription encryption keys and saves them."""

        self._generate_jmap_push_keys()
        frappe.msgprint(_("JMAP Push keys generated successfully."), alert=True)

    def _generate_jmap_push_keys(self) -> None:
        """Generates a new ECDH P-256 key pair and auth secret for JMAP push encryption and saves them."""

        pair = PushKeyPair.generate()

        self.jmap_push_p256dh = pair.keys.p256dh
        self.jmap_push_private_key = pair.private_key
        self.jmap_push_auth = pair.auth

        self.flags.ignore_mandatory = True
        self.flags.ignore_validate = True
        self.save()

    def clear_cache(self) -> None:
        """Clears the Cache."""

        frappe.cache.delete_value("mail-settings")


def _unbase64(text: str) -> bytes:
    """URL-safe base64 to bytes, whether or not the text kept its padding."""

    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
