import frappe
from frappe import _

from suite.mail.doctype.push_subscription.push_subscription import replace_site_push_subscription
from suite.mail.utils import log_mail_error
from suite.mail.utils.user import get_jmap_configured_users


def execute() -> None:
    """Swap every site push subscription for one whose URL carries the user's token.

    The push endpoint now refuses a push without that token, and the mail server cannot change
    an existing subscription's URL.
    """

    if not frappe.utils.get_url().startswith("https://"):
        return

    for user in get_jmap_configured_users():
        try:
            replace_site_push_subscription(user)
        except Exception as e:
            log_mail_error(
                _("Push Subscription Update Failed"),
                _("Failed to give user {0} a push subscription with a token: {1}").format(user, str(e)),
            )
