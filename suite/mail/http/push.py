"""User-owned push subscription operations, and the sender pictures push notifications show."""

from typing import NotRequired, TypedDict

import frappe
from frappe.rate_limiter import rate_limit
from werkzeug.wrappers import Response

from suite.composition.http import Route, RouteKind
from suite.mail.doctype.push_subscription.push_subscription import (
    add_push_subscription,
    fetch_push_subscriptions,
    renew_push_subscription,
)
from suite.mail.doctype.push_subscription.push_subscription import (
    bulk_delete as delete_push_subscriptions,
)
from suite.mail.notification_pictures import read_picture


class UserInput(TypedDict):
    user: str


class ListInput(UserInput):
    page: NotRequired[int]
    limit: NotRequired[int]


class CreateInput(UserInput):
    device_client_id: NotRequired[str | None]
    url: NotRequired[str | None]
    types: NotRequired[list[str] | None]


class RenewInput(UserInput):
    id: str


class DeleteInput(TypedDict):
    names: list[str]


class Subscription(TypedDict):
    user: str
    id: str
    name: str
    device_client_id: str
    this_site: bool
    expires: str | None
    types: str
    creation: str
    modified: str


_OPERATIONS: tuple[tuple[str, str, RouteKind, str, object, object], ...] = (
    (
        "/api/method/suite.mail.doctype.push_subscription.push_subscription.fetch_push_subscriptions",
        "fetch_push_subscriptions",
        "query",
        "push.list",
        ListInput,
        list[Subscription],
    ),
    (
        "/api/method/suite.mail.doctype.push_subscription.push_subscription.add_push_subscription",
        "add_push_subscription",
        "mutation",
        "push.create",
        CreateInput,
        str,
    ),
    (
        "/api/method/suite.mail.doctype.push_subscription.push_subscription.renew_push_subscription",
        "renew_push_subscription",
        "mutation",
        "push.renew",
        RenewInput,
        type(None),
    ),
    (
        "/api/method/suite.mail.doctype.push_subscription.push_subscription.bulk_delete",
        "delete_push_subscriptions",
        "mutation",
        "push.delete",
        DeleteInput,
        type(None),
    ),
)


CONTRACT_ROUTES = tuple(
    Route(
        "POST",
        path,
        handler,
        kind=kind,
        public_name=public_name,
        body=body,
        output=output,
        envelope="message",
        errors=(frappe.PermissionError, frappe.ValidationError),
    )
    for path, handler, kind, public_name, body, output in _OPERATIONS
)


ROUTES = (
    Route(
        "GET",
        "notification-pictures/{token}",
        "notification_picture",
        kind="query",
        public_name="push.picture",
        allow_guest=True,
        stream=True,
        errors=(frappe.DoesNotExistError, frappe.RateLimitExceededError),
    ),
)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@rate_limit(limit=120, seconds=60)
def notification_picture(token: str) -> Response:
    """Send the sender's picture a push notification's signed link names, to a device with no session."""
    picture = read_picture(token)
    answer = Response(picture.content, mimetype=picture.mimetype)
    answer.headers["Cache-Control"] = "private, max-age=86400"
    answer.headers["X-Content-Type-Options"] = "nosniff"
    answer.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return answer
