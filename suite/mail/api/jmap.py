from functools import wraps
from urllib.parse import unquote

import frappe
from frappe.utils import random_string
from jmap.models.push import CalendarAlert, PushVerification

from suite import calendar
from suite.calendar.doctype.calendar_event.calendar_event import (
    announce_calendar_change,
    enqueue_send_event_alert_notification,
)
from suite.mail.doctype.mail_message.mail_message import enqueue_fetch_changes
from suite.mail.doctype.push_subscription.push_subscription import (
    get_push_subscription_keys,
    is_jmap_push_notifications_frozen,
    is_push_url_token_valid,
    read_jmap_push,
    verify_push_subscription,
)
from suite.mail.doctype.user_account.user_account import holds_account, is_jmap_account_belongs_to_user
from suite.mail.jmap import invalidate_jmap_identities_cache, invalidate_jmap_mailboxes_cache
from suite.mail.utils.logger import PushLogger, get_push_logger
from suite.utils.rate_limiter import dynamic_rate_limit

CALENDAR_ENTITIES = {"Calendar", "CalendarEvent"}
"""Changes an open Calendar shows: one announcement per account covers both."""


def with_push_user_in_form_dict(fn):
    """Puts the push URL's user in form_dict, where the rate limiter reads its key.

    A JSON push body replaces form_dict, so the query string's user is not there otherwise.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        frappe.form_dict.user = unquote(frappe.request.args.get("user") or "")
        return fn(*args, **kwargs)

    return wrapper


@frappe.whitelist(methods=["POST"], allow_guest=True, rate_limit=None)
@with_push_user_in_form_dict
@dynamic_rate_limit()
def push_notification() -> dict:
    """Handle JMAP Push Notification.

    Only a push carrying the user's token from the subscription URL is acted on. The reply is the
    same for every push, so it does not tell a caller which users exist or which tokens are valid.
    """

    ctx = {
        "req_id": random_string(10),
        "ip": frappe.request.remote_addr,
    }
    logger = get_push_logger(ctx)

    try:
        _handle_push(logger, ctx)
    except Exception:
        logger.exception("failed-to-process", traceback=frappe.get_traceback())

    return {"status": "received"}


def _handle_push(logger: PushLogger, ctx: dict) -> None:
    logger.debug("push-received")

    user = frappe.request.args.get("user")
    if not user:
        logger.warning("missing-user")
        return

    user = unquote(user)
    ctx["user"] = user

    if not is_push_url_token_valid(user, frappe.request.args.get("token")):
        logger.warning("invalid-token")
        return

    if not frappe.db.get_value("User", user, "enabled"):
        logger.warning("unknown-user")
        return

    if is_jmap_push_notifications_frozen(user):
        logger.warning("push-frozen")
        return

    keys = get_push_subscription_keys()
    content_encoding = frappe.request.headers.get("Content-Encoding", "")

    if keys:
        logger.debug("encrypted-payload-expected")

        if content_encoding != "aes128gcm":
            logger.warning("invalid-content-encoding", encoding=content_encoding)
            return

        logger.debug("decrypting-payload")
    else:
        logger.debug("using-plain-json-payload")

    pushed = read_jmap_push(frappe.request.get_data(), encrypted=bool(keys))
    ctx["type"] = pushed.TAG
    logger.debug("push-type-received")

    if isinstance(pushed, PushVerification):
        logger.info("verifying-subscription")

        verify_push_subscription(user, pushed.push_subscription_id, pushed.verification_code)

        logger.info("subscription-verified")
        return

    if isinstance(pushed, CalendarAlert):
        ctx["account"] = pushed.account_id

        if not is_jmap_account_belongs_to_user(pushed.account_id, user):
            logger.warning("account-not-held-by-user")
            return

        logger.info("calendar-alert-received")
        enqueue_send_event_alert_notification(user, pushed.to_wire(), ctx=ctx)
        return

    logger.debug("state-change-received")

    for account, changes in pushed.changed.items():
        ctx["account"] = account

        if not is_jmap_account_belongs_to_user(account, user):
            logger.warning("account-not-held-by-user")
            continue

        if changes.keys() & CALENDAR_ENTITIES:
            logger.debug("announcing-calendar-change")
            announce_calendar_change(user, account)
        calendar.hear_of_push(user, account, changes.keys())

        for entity, state in changes.items():
            if entity in CALENDAR_ENTITIES:
                pass

            elif entity == "Email":
                logger.debug("queueing-email-sync", entity=entity, state=state)
                enqueue_fetch_changes(user, account, state, ctx=ctx)

            elif entity == "Mailbox":
                if holds_account(account, user):
                    logger.debug("invalidating-mailbox-cache", entity=entity, state=state)
                    invalidate_jmap_mailboxes_cache(account)

            elif entity == "Identity":
                if holds_account(account, user):
                    logger.debug("invalidating-identity-cache", entity=entity, state=state)
                    invalidate_jmap_identities_cache(account)

            elif entity != "CalendarEventNotification":
                logger.warning("unhandled-state-change-entity", entity=entity)
