"""Your own mail is always read: mark read what arrived unread before that held.

The copy of your own mail delivered back to you, when you were also a recipient (in Cc, or a group
you are in), arrived unread and left its conversation unread. New mail is marked read as it is
picked up (`suite.mail.doctype.mail_message.mail_message.fetch_changes`); this marks the mail
already there, once.

Mail that a reply reminder or a snooze brought back unread is left as it is: that is meant to be
seen as new.
"""

import frappe

from suite.mail.doctype.mail_message.mail_message import (
    OWN_MAIL_PROPERTIES,
    as_own_mail_candidate,
    own_mail,
    try_set_seen,
)
from suite.mail.doctype.user_account.user_account import get_enabled_account_user
from suite.mail.jmap import get_account_client
from suite.mail.pins import RETURNED_KEYWORD
from suite.mail.utils import log_mail_error
from suite.mail.utils.user import get_account_emails
from suite.utils import enqueue_job, user_context

ONLINE = True

BATCH_SIZE = 100

JOB_TIMEOUT = 3600


def execute() -> None:
    """Deferred to background jobs: each account needs a live JMAP session, which is not reliably
    reachable during ``bench migrate``. A re-run finds nothing left to mark."""

    frappe.enqueue(mark_own_mail_read, queue="long", enqueue_after_commit=True, timeout=JOB_TIMEOUT)


def mark_own_mail_read(accounts: list[str] | None = None) -> None:
    """Mark the own unread mail of the first of `accounts` read, then queue the rest: one account
    per job, every account when `accounts` is None. An account that fails is logged and the chain
    goes on."""

    if accounts is None:
        accounts = frappe.get_all("JMAP Account", pluck="name")
    if not accounts:
        return

    try:
        mark_account_own_mail_read(accounts[0])
    except Exception:
        log_mail_error(
            f"Could not mark the own mail of {accounts[0]} read", frappe.get_traceback(with_context=True)
        )

    if rest := accounts[1:]:
        enqueue_job(mark_own_mail_read, queue="long", timeout=JOB_TIMEOUT, accounts=rest)


def mark_account_own_mail_read(account: str) -> list[str]:
    """Mark read the account's unread own mail (see `own_mail`), and say which.

    An account whose user is disabled or gone is left alone: the mail server lets nobody in as
    that user. The server's `from` filter matches text, so it only narrows the search; `own_mail`
    decides. One that isn't marked is stepped over, so the next round asks for the mail after it.
    """

    user = get_enabled_account_user(account)
    if not user:
        return []

    with user_context(user):
        addresses = get_account_emails(account)
        if not addresses:
            return []

        client = get_account_client(account)
        unread_from_own_addresses = {
            "operator": "AND",
            "conditions": [
                {"notKeyword": "$seen"},
                {"operator": "OR", "conditions": [{"from": address} for address in sorted(addresses)]},
            ],
        }

        marked: list[str] = []
        position = 0
        while True:
            with client.batch() as b:
                query = b.mail.email.query(
                    filter=unread_from_own_addresses,
                    sort=[{"property": "receivedAt", "isAscending": False}],
                    position=position,
                    limit=BATCH_SIZE,
                )
                get = b.mail.email.get(ids=query.ref_ids(), properties=OWN_MAIL_PROPERTIES)
            emails = [email.to_wire() for email in get.result.items]
            if not emails:
                return marked

            unread = [as_own_mail_candidate(email) for email in emails if _still_unread(email)]
            ids = list(own_mail(account, unread)) if unread else []
            changed, _complete = try_set_seen(account, ids, True) if ids else ([], True)
            marked += changed
            position += len(emails) - len(changed)


def _still_unread(email: dict) -> bool:
    """Unread, and not brought back unread on purpose."""

    keywords = email.get("keywords") or {}
    return not (keywords.get("$seen") or keywords.get(RETURNED_KEYWORD))
