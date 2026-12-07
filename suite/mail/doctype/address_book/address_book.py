# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, today

from suite.mail.doctype.user_account.user_account import get_user_for_jmap_account
from suite.mail.jmap import (
    JMAP_REFUSALS,
    chunked_set,
    format_method_error,
    format_set_error,
    get_account_client,
)
from suite.utils import parse_filters
from suite.utils.validation import JSONList


class AddressBook(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        _name: DF.Data
        account: DF.Link
        default: DF.Check
        description: DF.SmallText | None
        id: DF.Data | None
        may_admin: DF.Check
        may_delete: DF.Check
        may_read: DF.Check
        may_write: DF.Check
        sort_order: DF.Int
        subscribed: DF.Check
    # end: auto-generated types

    def db_insert(self, *args, **kwargs) -> None:
        self.id = add_address_book(
            self.account,
            self._name,
            self.description,
            self.sort_order,
            bool(self.default),
            bool(self.subscribed),
        )
        self.name = f"{self.account}|{self.id}"

    def load_from_db(self) -> AddressBook:
        account, id = parse_address_book_name(self.name)
        address_book = get_address_book(account, id)
        return super(Document, self).__init__(address_book)

    def db_update(self) -> None:
        account, id = parse_address_book_name(self.name)
        update_address_book(
            account,
            id,
            self._name,
            self.description,
            self.sort_order,
            bool(self.default),
            bool(self.subscribed),
        )
        self.reload()

    def delete(self) -> None:
        account, id = parse_address_book_name(self.name)
        delete_address_books(account, [id])

    @staticmethod
    def get_list(filters=None, page_length=20, **kwargs) -> list:
        filters = parse_filters(filters)
        id = filters.get("id")
        account = filters.get("account")

        if not account:
            frappe.msgprint(_("Please select an account to view address books."), alert=True)
            return []

        address_books = []
        if id:
            if address_book := get_address_book(account, id, raise_exception=False):
                address_books.append(address_book)
        else:
            address_books = fetch_address_books(account, limit=page_length)

        if not address_books:
            frappe.msgprint(_("No address book found."), alert=True)

        return address_books

    @staticmethod
    def get_count(filters=None, **kwargs) -> int:
        filters = parse_filters(filters)
        account = filters.get("account")

        if account:
            if get_user_for_jmap_account(account, raise_exception=False):
                return cint(frappe.cache.get_value(_get_total_cache_key(account)))

        return 0

    @staticmethod
    def get_stats(**kwargs) -> dict:
        return {}


def parse_address_book_name(name: str) -> tuple[str, str]:
    """Splits an Address Book name `account|id` into its bare `account` and `id`."""

    validate_address_book_name_format(name)
    account, id = name.split("|")
    return account, id


def validate_address_book_name_format(name: str) -> None:
    """Validates that the address book name is in the format 'account|id'."""

    parts = name.split("|")
    if len(parts) != 2:
        frappe.throw(_("Address Book name must be in the format 'account|id'."))


def _get_total_cache_key(account: str) -> str:
    """Returns a cache key for total address books count for the given account."""

    return f"{account}:address_books:total"


@frappe.whitelist(methods=["POST"])
def bulk_delete(names: JSONList[str]) -> None:
    """Deletes multiple address books given their names."""

    accounts_map = {}
    for name in names:
        account, id = parse_address_book_name(name)
        accounts_map.setdefault(account, []).append(id)

    for account, ids in accounts_map.items():
        delete_address_books(account, ids)

    frappe.msgprint(_("Address Books deleted successfully."), alert=True)


@frappe.whitelist(methods=["POST"])
def add_address_book(
    account: str,
    name: str,
    description: str | None = None,
    sort_order: int = 0,
    default: bool = False,
    subscribed: bool = True,
) -> str:
    """Adds a address book for the given account with the specified parameters."""

    creation_id = str(uuid7())
    address_book = {
        "name": name,
        "description": description,
        "sortOrder": int(sort_order or 0),
        "isSubscribed": bool(subscribed or False),
    }
    kwargs = {"onSuccessSetIsDefault": f"#{creation_id}"} if default else {}

    client = get_account_client(account)
    title = _("Address Book Creation Error")
    try:
        with client.batch() as b:
            h = b.contacts.address_book.set(create={creation_id: address_book}, **kwargs)
        response = h.result
    except JMAP_REFUSALS as e:
        frappe.throw(_(format_method_error(e)), title=title)

    if id := response.created_id(creation_id):
        return id

    frappe.throw(_(format_set_error(response.not_created.get(creation_id))), title=title)


@frappe.whitelist()
def get_address_book(account: str, id: str, raise_exception: bool = True) -> dict | None:
    """Returns address book details for the given account and id."""

    client = get_account_client(account)
    with client.batch() as b:
        h = b.contacts.address_book.get(ids=[id])

    if address_books := h.result.items:
        return format_address_book(account, address_books[0].to_wire())

    if raise_exception:
        frappe.throw(
            _("Address Book with ID {0} not found in account {1}.").format(
                frappe.bold(id), frappe.bold(account)
            ),
            title=_("Address Book Not Found"),
        )


@frappe.whitelist(methods=["POST"])
def update_address_book(
    account: str,
    id: str,
    name: str,
    description: str | None = None,
    sort_order: int = 0,
    default: bool = False,
    subscribed: bool = True,
) -> None:
    """Updates an existing address book with the given parameters."""

    address_book = {
        "name": name,
        "description": description,
        "sortOrder": int(sort_order or 0),
        "isSubscribed": bool(subscribed or False),
    }
    kwargs = {"onSuccessSetIsDefault": id} if default else {}

    client = get_account_client(account)
    title = _("Address Book Update Error")
    try:
        with client.batch() as b:
            h = b.contacts.address_book.set(update={id: address_book}, **kwargs)
        response = h.result
    except JMAP_REFUSALS as e:
        frappe.throw(_(format_method_error(e)), title=title)

    if id not in response.updated:
        frappe.throw(_(format_set_error(response.not_updated.get(id))), title=title)


@frappe.whitelist(methods=["POST"])
def delete_address_books(account: str, ids: list[str]) -> None:
    """Deletes address books for the given account and list of address book IDs."""

    client = get_account_client(account)
    try:
        result = chunked_set(
            client,
            lambda b, chunk: b.contacts.address_book.set(destroy=chunk, onDestroyRemoveContents=True),
            ids,
        )
    except JMAP_REFUSALS as e:
        frappe.throw(_(format_method_error(e)), title=_("Address Book Deletion Error"))

    if result.not_destroyed:
        error_messages = []
        for id, error in result.not_destroyed.items():
            error_messages.append(f"{id}: {format_set_error(error)}")
        frappe.throw(
            _("Address Book Deletion Error(s):<br>{0}").format("<br>".join(error_messages)),
            title=_("Address Book Deletion Error"),
        )


@frappe.whitelist()
def fetch_address_books(account: str, page: int = 1, limit: int = 10) -> list:
    """Returns a list of address books for the given account."""

    client = get_account_client(account)
    with client.batch() as b:
        h = b.contacts.address_book.get()

    address_books = [a.to_wire() for a in h.result.items]
    formatted_address_books = [format_address_book(account, book) for book in address_books]
    sorted_address_books = sorted(formatted_address_books, key=lambda x: x["sort_order"])
    frappe.cache.set_value(_get_total_cache_key(account), len(address_books), expires_in_sec=600)

    start = (page - 1) * limit
    end = start + limit

    return sorted_address_books[start:end]


def format_address_book(account: str, address_book: dict) -> dict:
    """Formats address book data for display."""

    sort_order = cint(address_book["sortOrder"])
    rights = address_book.get("myRights") or {}

    return {
        "name": f"{account}|{address_book['id']}",
        "account": account,
        "id": address_book["id"],
        "_name": address_book["name"],
        "sort_order": sort_order,
        "description": address_book["description"],
        "default": cint(bool(address_book["isDefault"])),
        "subscribed": cint(bool(address_book["isSubscribed"])),
        "may_read": cint(rights.get("mayRead", False)),
        "may_write": cint(rights.get("mayWrite", False)),
        "may_admin": cint(rights.get("mayAdmin", False)),
        "may_delete": cint(rights.get("mayDelete", False)),
        "creation": today(),
        "modified": today(),
    }


def has_permission(doc: Document, ptype: str, user: str | None = None) -> bool:
    if doc.doctype != "Address Book":
        return False

    return bool(get_user_for_jmap_account(doc.account, raise_exception=False))
