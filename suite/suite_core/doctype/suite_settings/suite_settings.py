import frappe
from frappe import _
from frappe.model.document import Document

from suite.mail import mailroom, suite_cloud
from suite.suite_core.utils import is_suite_cloud_configured, uses_suite_cloud_fake


class SuiteSettings(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        contact_email: DF.Data | None
        is_onboarded: DF.Check
        mail_connection_source: DF.Data | None
        mail_tenant: DF.Data | None
        mail_tenant_secret: DF.Password | None
        mailroom_url: DF.Data | None
        suite_cloud_secret: DF.Password | None
        suite_cloud_tenant: DF.Data | None
        suite_cloud_url: DF.Data | None
        workspace_logo: DF.AttachImage | None
        workspace_name: DF.Data | None
    # end: auto-generated types

    def validate(self) -> None:
        if not frappe.flags.in_migrate:
            self.warn_about_plain_http()
        mailroom.prepare_settings(self)

    def warn_about_plain_http(self) -> None:
        """The tenant secret travels with every request; over http it is readable on the way."""

        url = (self.suite_cloud_url or "").strip().lower()
        if url and not url.startswith("https://") and not frappe.conf.developer_mode:
            frappe.msgprint(
                _("Suite Cloud URL is not https: the tenant secret would travel in the clear."),
                indicator="orange",
                alert=True,
            )

    def on_update(self) -> None:
        """Suite Cloud shows the workspace name as the site's title and mails the contact address.

        The push runs after commit in the background: a slow or unreachable Suite Cloud must not
        hold up, or undo, an admin saving the settings.
        """

        mailroom.finish_settings(self)
        changes = self._profile_changes()
        if changes:
            frappe.enqueue(
                "suite.mail.directory.push_tenant_profile",
                enqueue_after_commit=True,
                job_id="suite-tenant-profile",
                deduplicate=True,
                **changes,
            )

    def _profile_changes(self) -> dict[str, str]:
        before = self.get_doc_before_save()
        if not before:
            return {}
        changes = {}
        if (before.workspace_name or "") != (self.workspace_name or ""):
            changes["title"] = self.workspace_name or ""
        if (before.contact_email or "") != (self.contact_email or ""):
            changes["contact_email"] = self.contact_email or ""
        return changes

    @frappe.whitelist()
    def validate_suite_cloud_credentials(self) -> dict:
        """Checks the Suite Cloud credentials, then reads and saves the site's mail settings again.

        Reads the effective configuration, so credentials written to the site config by Frappe
        Cloud are checked too; unsaved edits on the form are not. Suite Cloud calls this after it
        sets up a site or changes one of its secrets.
        """

        frappe.only_for("System Manager")
        is_suite_cloud_configured(raise_exception=True)
        site = suite_cloud.get_client().call("tenant.ping")
        connection = None if uses_suite_cloud_fake() else mailroom.refresh()

        message = _("Connected to Suite Cloud as tenant {0}.").format(frappe.bold(site.get("title")))
        indicator = "green"
        if connection:
            message += "<br>" + _("Mail uses {0}.").format(frappe.bold(connection["mailroom_url"]))
        else:
            message += "<br>" + _("This tenant has no mail.")
            indicator = "orange"
        frappe.msgprint(message, title=_("Suite Cloud"), indicator=indicator)
        return site
