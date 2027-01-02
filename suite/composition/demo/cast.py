"""The six Northwind people: the one place their names and addresses are written."""

from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass

import frappe

DOMAIN = "northwind.test"


@dataclass(frozen=True)
class Person:
    first: str
    last: str
    team: str
    job: str
    admin: bool = False

    @property
    def key(self) -> str:
        return self.first.lower()

    @property
    def name(self) -> str:
        return f"{self.first} {self.last}"

    @property
    def email(self) -> str:
        return f"{self.key}@{DOMAIN}"

    @property
    def user(self) -> str:
        """Their user ID, found by email: a site gives new users random IDs."""
        user = frappe.db.get_value("User", {"email": self.email})
        if not user:
            raise LookupError(f"No user has the address {self.email}")
        return user


PEOPLE = (
    Person("Maya", "Chen", "Product", "Product lead / Suite Admin", admin=True),
    Person("Leo", "Park", "Design", "Product designer"),
    Person("Arjun", "Rao", "Engineering", "Engineering lead"),
    Person("Nisha", "Patel", "Engineering", "Software engineer"),
    Person("Theo", "Williams", "Marketing", "Growth lead"),
    Person("Sofia", "Martinez", "Finance", "Finance and operations"),
)
PEOPLE_BY_KEY = {person.key: person for person in PEOPLE}
EVERYONE = tuple(PEOPLE_BY_KEY)
EMAILS = tuple(person.email for person in PEOPLE)


def email_of(key: str) -> str:
    return PEOPLE_BY_KEY[key].email


def user_of(key: str) -> str:
    return PEOPLE_BY_KEY[key].user


def existing_users() -> list[str]:
    """The IDs of the Northwind users this site holds."""
    return frappe.get_all("User", filters={"email": ["in", EMAILS]}, pluck="name")


@contextmanager
def acting_as(user: str) -> Generator[None]:
    """Run the block as `user`, then hand the session back to whoever held it."""
    previous = frappe.session.user
    frappe.set_user(user)
    try:
        yield
    finally:
        frappe.set_user(previous)
