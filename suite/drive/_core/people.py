"""The one shape a user is published in, and the one lookup that builds it.

A Drive row names a user by their `User` id: `owner`, a grant `principal`, an
activity `actor`. A page shows the person, not the id, so wherever a user is
published they are published as a `Person`: the id, the full name, the email,
the avatar, and whether they are a Guest. One lookup answers a whole response:
a children page, a view, or a grant list collects the ids it names and calls
`people` once.
"""

from collections.abc import Iterable
from typing import NotRequired, TypedDict

import frappe
from frappe import _

MAX_MENTIONS = 50

IN_DIRECTORY_SQL = """
    enabled = 1
    AND EXISTS (
        SELECT 1 FROM `tabHas Role`
        WHERE parenttype = 'User' AND parent = `tabUser`.name AND role IN ('Suite User', 'Suite Guest')
    )
    AND name NOT IN ('Administrator', 'Guest')
"""

_ENABLED_PEOPLE = f"""
    SELECT name, ({IN_DIRECTORY_SQL}) AS in_directory
    FROM `tabUser`
    WHERE name IN %(ids)s AND enabled = 1 AND name != 'Guest'
"""


_PEOPLE = """
    SELECT name, full_name, user_image, email, EXISTS (
        SELECT 1 FROM `tabHas Role`
        WHERE parenttype = 'User' AND parent = `tabUser`.name AND role = 'Suite Guest'
    ) AS is_guest
    FROM `tabUser`
    WHERE name IN %(ids)s
"""


class Person(TypedDict):
    id: str
    full_name: str
    user_image: str | None
    email: str | None
    is_guest: bool


class PersonOnNode(TypedDict):
    has_access: bool
    is_blocked: NotRequired[bool]


def people(ids: Iterable[str | None]) -> dict[str, Person]:
    """Answer one Person per distinct id in one query.

    A deleted user, or an id that never named one, answers a fallback Person
    named "Unknown", so a row that names them still publishes. Administrator and
    Guest answer no email: Administrator's is often a real inbox, and their ids
    were never addresses.
    """
    wanted = sorted({user for user in ids if user})
    if not wanted:
        return {}
    rows = frappe.db.sql(_PEOPLE, {"ids": wanted}, as_dict=True)
    found = {
        row.name: person(
            row.name,
            row.full_name,
            row.user_image,
            None if row.name in frappe.STANDARD_USERS else row.email,
            bool(row.is_guest),
        )
        for row in rows
    }
    return {user: found.get(user) or person(user, _("Unknown"), None, None) for user in wanted}


def enabled_people(ids: Iterable[str]) -> dict[str, bool]:
    """Answer each enabled user among `ids` by stored name, and whether people search lists them.

    Guest is no one. One query answers any number of ids.
    """
    wanted = list({user for user in ids if user})
    if not wanted:
        return {}
    rows = frappe.db.sql(_ENABLED_PEOPLE, {"ids": wanted}, as_dict=True)
    return {row.name: bool(row.in_directory) for row in rows}


def person(
    user: str, full_name: str | None, user_image: str | None, email: str | None, is_guest: bool = False
) -> Person:
    return {
        "id": user,
        "full_name": full_name or email or user,
        "user_image": user_image or None,
        "email": email or None,
        "is_guest": is_guest,
    }


def guests(ids: Iterable[str]) -> set[str]:
    """Answer which of `ids` are Guests, people from outside the company, in one query."""
    wanted = list(set(ids))
    if not wanted:
        return set()
    return set(
        frappe.get_all(
            "Has Role",
            filters={"parenttype": "User", "role": "Suite Guest", "parent": ["in", wanted]},
            pluck="parent",
        )
    )
