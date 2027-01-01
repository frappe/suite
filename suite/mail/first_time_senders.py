# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Which messages come from a first-time sender: an address the account has had no mail from before,
and has never written to.

Kept apart from screening: this says only whether the account knows the address. What the account
trusts is left to the interface, which doesn't warn about mail from a trusted domain. Mail in Junk
doesn't make a sender known, or a spammer would be by their second try.
"""

from collections.abc import Iterable

import frappe
from frappe import _

from suite.mail import conversations
from suite.mail.doctype.user_account.user_account import get_user_for_jmap_account
from suite.mail.jmap import get_account_client, get_mailbox_id_by_role
from suite.mail.utils.user import get_account_emails

RECIPIENT_FIELDS = ("to", "cc", "bcc")
MATCHES_READ = 20


def first_time_ids(account: str, ids: list[str]) -> list[str]:
    """The ids, among up to `READ_LIMIT` messages, of those from a first-time sender.

    A sender's messages in the same conversation don't make them known, so every message of the
    conversation they first wrote in is one. Writing to them does, at any time.
    """

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    ids = list(dict.fromkeys(ids or []))
    if len(ids) > conversations.READ_LIMIT:
        raise frappe.ValidationError(
            _("At most {0} messages can be read at once.").format(conversations.READ_LIMIT)
        )

    own = {email.lower() for email in get_account_emails(account)}
    received = [
        message
        for message in conversations.read_skeletons(account, ids)
        if not message["draft"] and _address(message) and _address(message) not in own
    ]
    if not received:
        return []

    known = _written_to(account, {_address(message) for message in received})
    unwritten = [message for message in received if _address(message) not in known]
    heard = _heard_from_before(account, unwritten)
    return [message["id"] for message in unwritten if message["id"] not in heard]


def _address(message: dict) -> str:
    return (message.get("from_email") or "").strip().lower()


def _written_to(account: str, addresses: Iterable[str]) -> set[str]:
    """Those of `addresses` that mail in Sent went to."""

    sent = get_mailbox_id_by_role(account, "sent")
    if not sent:
        return set()

    with get_account_client(account).batch() as b:
        found = {}
        for address in addresses:
            to_them = {"operator": "OR", "conditions": [{field: address} for field in RECIPIENT_FIELDS]}
            query = b.mail.email.query(
                filter={"operator": "AND", "conditions": [{"inMailbox": sent}, to_them]},
                limit=MATCHES_READ,
            )
            found[address] = b.mail.email.get(ids=query.ref_ids(), properties=list(RECIPIENT_FIELDS))
    return {
        address
        for address, handle in found.items()
        if any(_names(item.to_wire(), RECIPIENT_FIELDS, address) for item in handle.result.items)
    }


def _heard_from_before(account: str, messages: list[dict]) -> set[str]:
    """The ids of `messages` whose sender had written before, in another conversation."""

    if not messages:
        return set()

    junk = get_mailbox_id_by_role(account, "junk")
    with get_account_client(account).batch() as b:
        found = {}
        for message in messages:
            conditions = [{"from": _address(message)}, {"before": message["received_at"]}]
            if junk:
                conditions.append({"inMailboxOtherThan": [junk]})
            query = b.mail.email.query(
                filter={"operator": "AND", "conditions": conditions},
                sort=[{"property": "receivedAt", "isAscending": True}],
                collapseThreads=True,
                limit=MATCHES_READ,
            )
            found[message["id"]] = b.mail.email.get(ids=query.ref_ids(), properties=["threadId", "from"])
    return {
        message["id"]
        for message in messages
        if any(
            email["threadId"] != message["thread_id"] and _names(email, ("from",), _address(message))
            for email in (item.to_wire() for item in found[message["id"]].result.items)
        )
    }


def _names(email: dict, fields: Iterable[str], address: str) -> bool:
    """Whether one of the fields holds exactly this address: the server's own match is looser."""

    return any(
        (person.get("email") or "").strip().lower() == address
        for field in fields
        for person in email.get(field) or []
    )
