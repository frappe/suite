# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document

from suite.suite_core.frappe_account import oauth
from suite.suite_core.frappe_account.site import validate_site_url


class FrappeAccountSettings(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        client_id: DF.Data | None
        client_secret: DF.Password | None
        enabled: DF.Check
        redirect_uri: DF.Data | None
        registered_redirect_uri: DF.Data | None
        site_url: DF.Data | None
    # end: auto-generated types

    """Which Frappe site people here connect their account on, and this site's OAuth Client there."""

    @property
    def redirect_uri(self) -> str:
        return oauth.redirect_uri()

    def validate(self) -> None:
        self.site_url = validate_site_url(self.site_url)
        if self.flags.registering or self.is_new():
            return
        if self.has_value_changed("site_url") and not self.has_value_changed("client_id"):
            self.client_id = None
            self.client_secret = None
        if self.has_value_changed("client_id"):
            self.registered_redirect_uri = None

    def on_update(self) -> None:
        """Every connection was made with one site and one OAuth Client, and its tokens are good
        there alone. Pointed at another, they go: each person connects again."""

        if self.flags.registering:
            return
        if self.has_value_changed("site_url") or self.has_value_changed("client_id"):
            oauth.forget_all_connections()
