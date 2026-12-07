"""Device notifications through Frappe's notification relay, one relay project per installed app.

On a phone each product is an app of its own (ticket 047). Android names a notification after the
installed app whose scope holds the push worker, so each app has its own worker, scoped to its pages,
with its own push subscription. Firebase keeps one token per Firebase app on a device, so each app is
also its own relay project with its own Firebase app: Mail stays in `mail`, which existing
subscriptions use, and Calendar is `calendar`. The user's id is the address in each. An installed app
subscribes for itself; a browser tab, or the one Suite app, for every app. A tap opens the link the
notification carries, which is the app's own.
"""

from typing import Literal, TypedDict

import frappe
from frappe.push_notification import PushNotification

App = Literal["mail", "calendar"]
APPS: tuple[App, ...] = ("mail", "calendar")


class PushResult(TypedDict):
    success: bool
    message: str


def notify(
    user: str,
    app: App,
    title: str,
    body: str,
    link: str | None = None,
    icon: str | None = None,
    tag: str | None = None,
) -> bool:
    """Sends a notification to the user's devices subscribed for `app`. False when the relay is off.

    A notification with the same `tag` as one already shown replaces it."""
    pn = PushNotification(app)
    if not pn.is_enabled():
        return False
    data = {"tag": tag} if tag else None
    return pn.send_notification_to_user(user, title, body, link, icon, data)


@frappe.whitelist(methods=["POST"])
def subscribe(fcm_token: str, apps: list[str]) -> PushResult:
    """Subscribes this device's token for each of `apps`."""
    return _each(apps, lambda pn, user: pn.add_token(user, fcm_token))


@frappe.whitelist(methods=["POST"])
def unsubscribe(fcm_token: str, apps: list[str]) -> PushResult:
    """Unsubscribes this device's token from each of `apps`."""
    return _each(apps, lambda pn, user: pn.remove_token(user, fcm_token))


def _each(apps: list[str], call) -> PushResult:
    chosen = [app for app in APPS if app in (apps or [])]
    if not chosen:
        frappe.throw(frappe._("Choose an app to be notified for."), frappe.ValidationError)
    messages = []
    for app in chosen:
        success, message = call(PushNotification(app), frappe.session.user)
        if not success:
            return {"success": False, "message": message}
        messages.append(message)
    return {"success": True, "message": "; ".join(dict.fromkeys(messages))}
