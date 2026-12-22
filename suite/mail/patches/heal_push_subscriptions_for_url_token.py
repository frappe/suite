from suite.mail.doctype.push_subscription.push_subscription import queue_push_subscription_healing
from suite.mail.utils.user import get_jmap_configured_users

ONLINE = True


def execute() -> None:
    """Queue push subscription healing for every user, so each gets a push URL with a token.

    Healing replaces a subscription made before the URL carried a token. The daily renewal job
    heals any user this misses.
    """

    for user in get_jmap_configured_users():
        queue_push_subscription_healing(user)
