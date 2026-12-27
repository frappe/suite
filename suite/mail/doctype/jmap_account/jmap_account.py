# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt

from suite.mail.doctype.sieve_script.sieve_script import build_automation_sieve, maybe_build_automation_sieve
from suite.mail.doctype.user_account.user_account import (
    account_apps_cache_key,
    get_user_jmap_accounts,
    hide_outranked_accounts,
    holds_account,
    outranked_accounts,
)
from suite.mail.jmap import (
    chunked_set,
    format_set_error,
    get_account_client,
    get_cached_mailboxes,
    get_mailbox_id_by_role,
    has_cached_identities,
    has_cached_mailboxes,
    invalidate_jmap_identities_cache,
    invalidate_jmap_mailboxes_cache,
    is_provisioning,
)
from suite.mail.store import (
    Entity,
    get_account_namespace,
    get_blob_store,
    get_data_store,
    rebuild_email_address_index,
)
from suite.mail.store.quota import BYTES_PER_MB
from suite.mail.utils import log_mail_error
from suite.mail.utils.user import get_account_emails
from suite.store import destroy_namespace, get_search_base_path
from suite.utils import execute_with_logging, user_context
from suite.utils.lock import acquire_lock, release_lock
from suite.utils.user import is_suite_admin, is_system_manager

DEFAULT_MAILBOX_RENAMES = {
    "inbox": ("Inbox", "Inbox"),
    "sent": ("Sent Items", "Sent"),
    "drafts": ("Drafts", "Drafts"),
    "junk": ("Junk Mail", "Spam"),
    "trash": ("Deleted Items", "Trash"),
}

STANDARD_FOLDER_ROLES = frozenset({"inbox", "sent", "drafts", "archive", "junk", "trash"})
"""The folders a user sees in a shared account from the day it is shared with them."""


class JMAPAccount(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        _name: DF.Data
        account_id: DF.Data
        block_remote_images: DF.Check
        on_block_old_mail: DF.Literal["Ask", "Move to Junk", "Keep"]
        create_contacts_after_email_submit: DF.Check
        default_outgoing_email: DF.Data | None
        destroy_email_after_submit: DF.Check
        destroy_newsletter_after_submit: DF.Check
        enable_screening: DF.Check
        is_personal: DF.Check
        is_readonly: DF.Check
        keep_forwarded_email_in_thread: DF.Check
        message_cache_quota_mb: DF.Int
    # end: auto-generated types

    """Per-account settings shared across every user that has JMAP access to the account.

	The document is named by the bare JMAP account ID. Cache-related fields and actions
	operate on the *session user's* local store for the account, since the cache is kept
	per (user, account).
	"""

    @property
    def _user(self) -> str:
        """The user whose JMAP connection backs per-user operations on this shared account.

        Uses the creating user during insert (set via flags) and the session user otherwise,
        so cache lookups reflect the user currently viewing the document.
        """

        return self.flags.get("user") or frappe.session.user

    def _can_view_cache(self) -> bool:
        return bool(self.name) and not self.flags.in_delete and has_permission(self, "write")

    @property
    def has_cached_jmap_identities(self) -> int:
        """Check if there are cached JMAP identities for the account."""

        if not self._can_view_cache():
            return 0

        return cint(has_cached_identities(self.name))

    @property
    def has_cached_jmap_mailboxes(self) -> int:
        """Check if there are cached JMAP mailboxes for the account."""

        if not self._can_view_cache():
            return 0

        return cint(has_cached_mailboxes(self.name))

    @property
    def total_cached_blobs(self) -> int:
        """Get the total number of cached blobs for the account."""

        if not self._can_view_cache():
            return 0

        return get_blob_store(self.name).count()

    @property
    def total_cached_mail_messages(self) -> int:
        """Get the total number of cached mail messages for the account."""

        if not self._can_view_cache():
            return 0

        return get_data_store(self.name).count(Entity.EMAIL)

    @property
    def message_cache_size_mb(self) -> float:
        """Get the size of the account's cached mail messages in MB."""

        if not self._can_view_cache():
            return 0.0

        return flt(get_data_store(self.name).get_total_value_size(Entity.EMAIL) / BYTES_PER_MB, 1)

    @property
    def total_cached_contact_cards(self) -> int:
        """Get the total number of cached contact cards for the account."""

        if not self._can_view_cache():
            return 0

        return get_data_store(self.name).count(Entity.CONTACT_CARD)

    def validate(self) -> None:
        self.validate_default_outgoing_email()

    def validate_default_outgoing_email(self) -> None:
        """Keep the default outgoing email valid: fall back to the account's first identity
        when the chosen one isn't one of the account's identities."""

        if not self.default_outgoing_email or frappe.flags.in_migrate:
            return

        try:
            emails = get_account_emails(self._user, self.name)
        except Exception:
            return

        if self.default_outgoing_email not in emails:
            frappe.throw(
                _("Default Outgoing Email {0} is not one of the account's identities.").format(
                    frappe.bold(self.default_outgoing_email)
                )
            )

    def after_insert(self) -> None:
        maybe_create_archive_mailbox(self.name)

    def on_update(self) -> None:
        if frappe.flags.in_migrate:
            return

        if self.has_value_changed("enable_screening"):
            maybe_build_automation_sieve(self.name, activate=self.enable_screening)

    def on_trash(self) -> None:
        """Delete the account's auto-reply, which links to the account, so the account can go."""

        frappe.db.delete("Vacation Response", {"account": self.name})

    def after_delete(self) -> None:
        """Clear all caches related to the account when the settings are deleted."""

        self.clear_cached_jmap_identities()
        self.clear_cached_jmap_mailboxes()
        self.clear_cached_mail_messages()
        self.clear_cached_contact_cards()
        self.clear_cached_blobs()
        self.clear_search_indexes()

    @frappe.whitelist(methods=["POST"])
    def clear_cached_jmap_identities(self) -> None:
        """Clear all cached JMAP identities for the current account."""

        if self.has_clear_cache_permission():
            invalidate_jmap_identities_cache(self.name)

    @frappe.whitelist(methods=["POST"])
    def clear_cached_jmap_mailboxes(self) -> None:
        """Clear all cached JMAP mailboxes for the current account."""

        if self.has_clear_cache_permission():
            invalidate_jmap_mailboxes_cache(self.name)

    @frappe.whitelist(methods=["POST"])
    def clear_cached_blobs(self) -> None:
        """Clear all cached JMAP blobs for the current account."""

        if not self.has_clear_cache_permission():
            return

        get_blob_store(self.name).delete_all()

    @frappe.whitelist(methods=["POST"])
    def clear_cached_mail_messages(self) -> None:
        """Clear all cached mail messages for the current account."""

        if not self.has_clear_cache_permission():
            return

        get_data_store(self.name).delete_all(Entity.EMAIL)

    @frappe.whitelist(methods=["POST"])
    def clear_cached_contact_cards(self) -> None:
        """Clear all cached contact cards for the current account."""

        if not self.has_clear_cache_permission():
            return

        get_data_store(self.name).delete_all(Entity.CONTACT_CARD)

    @frappe.whitelist(methods=["POST"])
    def clear_search_indexes(self) -> None:
        """Delete all search indexes belonging to the current account.

        Removes only the account's namespace, leaving other accounts' indexes intact.
        """

        if not self.has_clear_cache_permission():
            return

        destroy_namespace(get_search_base_path(), get_account_namespace(self.name))

    @frappe.whitelist(methods=["POST"])
    def rebuild_search_index(self) -> None:
        """Rebuild the account's email-address index from its cached messages and contact cards."""

        if not self.has_clear_cache_permission():
            return

        rebuild_email_address_index(self.name)

    def has_clear_cache_permission(self) -> bool:
        """Check if the session user has permission to clear cache."""

        if has_permission(self, "write"):
            return True

        frappe.throw(
            _("You do not have permission to clear the cache for this account."), frappe.PermissionError
        )

    def _db_set(
        self,
        update_modified: bool = True,
        commit: bool = False,
        notify: bool = False,
        **kwargs,
    ) -> None:
        """Updates the document with the given key-value pairs."""

        self.db_set(kwargs, update_modified=update_modified, notify=notify, commit=commit)


def delete_orphaned_jmap_accounts() -> None:
    """Delete JMAP Accounts that are no longer linked to any user.

    JMAP Account settings are shared by account ID across every user with access, so a JMAP
    Account is only orphaned once the last user's User Account link is gone. The imports into an
    account go with it. Each account is deleted and committed on its own: one that cannot be
    deleted is logged and left for the next run.
    """

    from suite.mail import provider_import

    linked_accounts = frappe.db.get_all("User Account", distinct=True, pluck="account")
    orphaned_accounts = frappe.db.get_all(
        "JMAP Account", filters={"name": ["not in", linked_accounts]}, pluck="name"
    )

    for account in orphaned_accounts:
        try:
            provider_import.forget_account(account)
            frappe.delete_doc("JMAP Account", account, ignore_permissions=True, delete_permanently=True)
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Orphaned JMAP Account {account} could not be deleted")


def sync_jmap_accounts(user: str, accounts: dict[str, dict]) -> bool:
    """Ensure a shared JMAP Account document exists for each of the user's accounts. Returns
    whether this call did the sync: False when it left it to another run (see below).

    Settings are shared by account ID across every user with access, so documents for
    accounts the user can no longer see are intentionally left untouched.

    Serialized per user with a distributed lock: this runs on every User Settings save,
    including session-state changes that can fire concurrently from multiple tabs or jobs.
    Without it, two overlapping runs would both read an empty User Account set and each
    insert a link, leaving duplicate (user, account) rows (the doctype has no unique key).
    If the lock can't be acquired, another run is already syncing the same session snapshot,
    so skipping is safe.
    """

    lockname = f"sync_jmap_accounts:{user}"
    identifier = acquire_lock(lockname, acquire_timeout=0)
    if not identifier:
        return False

    previous_sieve_flag = frappe.flags.get("skip_automation_sieve_build")
    previous_archive_flag = frappe.flags.get("skip_archive_mailbox_creation")

    try:
        frappe.flags.skip_automation_sieve_build = True
        frappe.flags.skip_archive_mailbox_creation = True

        new_accounts = _ensure_jmap_account_docs(user, accounts)
        linked_accounts = _sync_user_accounts(user, set(accounts.keys()))

        with user_context(user):
            for account in _accounts_to_set_up(user, accounts, new_accounts):
                create_archive_mailbox(account)
                rename_default_mailboxes(account)
                build_automation_sieve(
                    account,
                    activate=True,
                    raise_exception=is_provisioning(user) and accounts[account]["isPersonal"],
                )
            for account in linked_accounts:
                if not accounts[account]["isPersonal"]:
                    subscribe_standard_folders(account)
    finally:
        frappe.flags.skip_automation_sieve_build = previous_sieve_flag
        frappe.flags.skip_archive_mailbox_creation = previous_archive_flag
        release_lock(lockname, identifier)

    return True


def _accounts_to_set_up(user: str, accounts: dict[str, dict], new_accounts: list[str]) -> list[str]:
    """The accounts whose folders and filters this sync sets up: those it just inserted and, during
    account setup, the user's own, whose document a failed attempt may have left with the setup
    undone. Every step looks at what the account already has, so repeating one is safe.

    A disabled user's setup reaches their own account and nothing else (§4.3)."""

    if not is_provisioning(user):
        return new_accounts

    own = [account for account, details in accounts.items() if details["isPersonal"]]
    if not frappe.get_cached_value("User", user, "enabled"):
        return own

    return list(dict.fromkeys(new_accounts + own))


def _ensure_jmap_account_docs(user: str, accounts: dict[str, dict]) -> list[str]:
    """Create the shared JMAP Account document for each account that doesn't have one yet.

    Returns the list of newly created account IDs. Existing documents are left untouched.
    """

    new_accounts = []
    for account_id, details in accounts.items():
        if frappe.db.exists("JMAP Account", account_id):
            continue

        doc = frappe.new_doc("JMAP Account")
        doc._name = details["name"]
        doc.account_id = account_id
        doc.is_personal = details["isPersonal"]
        doc.is_readonly = details["isReadOnly"]

        doc.enable_screening = doc.is_personal

        doc.flags.user = user

        doc.flags.ignore_links = True

        try:
            doc.insert(ignore_permissions=True)
        except frappe.DuplicateEntryError:
            continue

        new_accounts.append(doc.name)

    return new_accounts


def _sync_user_accounts(user: str, account_ids: set[str]) -> list[str]:
    """Reconcile the user's User Account links with the given set of account IDs. Returns the
    accounts this call linked.

    Guards against duplicate (user, account) links at two levels alongside the DB unique index:
    pre-existing duplicates are collapsed to a single row, and inserts tolerate the index
    rejecting a link that a concurrent sync created first.
    """

    user_account_map = {}
    duplicate_names = []
    for user_account in frappe.db.get_all("User Account", {"user": user}, ["name", "account"]):
        if user_account.account in user_account_map:
            duplicate_names.append(user_account.name)
        else:
            user_account_map[user_account.account] = user_account.name

    existing_account_ids = set(user_account_map.keys())

    accounts_to_add = account_ids - existing_account_ids
    accounts_to_remove = existing_account_ids - account_ids

    linked = []
    if accounts_to_add:
        user_settings = frappe.get_doc("User Settings", {"user": user})
        for account_id in accounts_to_add:
            doc = frappe.new_doc("User Account")
            doc.user = user
            doc.account = account_id
            doc.user_settings = user_settings.name
            try:
                doc.insert(ignore_permissions=True)
            except frappe.UniqueValidationError:
                continue
            linked.append(account_id)

    names_to_remove = duplicate_names + [user_account_map[account] for account in accounts_to_remove]
    if names_to_remove:
        frappe.db.delete("User Account", {"name": ["in", names_to_remove]})

    if accounts_to_add or accounts_to_remove:
        frappe.cache.delete_value(account_apps_cache_key(user))
        frappe.cache.delete_value(f"calendar|shared_calendars|{user}")

    return linked


def maybe_create_archive_mailbox(account: str) -> None:
    """Create the archive mailbox for the account if it does not already exist."""

    if frappe.flags.get("skip_archive_mailbox_creation"):
        return

    create_archive_mailbox(account)


def create_archive_mailbox(account: str) -> None:
    """Create the archive mailbox for the account if it does not already exist."""

    execute_with_logging(
        lambda: get_mailbox_id_by_role(account, "archive", create_if_not_exists=True),
        title=_("Archive Mailbox Creation Error"),
        user_message=_("Failed to create archive mailbox for account {0}").format(frappe.bold(account)),
        with_context=False,
        module="Mail",
    )


def subscribe_standard_folders(account: str) -> None:
    """Subscribe the session user to the account's standard folders.

    Subscription is per user (RFC 8621 §2), and a shared account's folders start unsubscribed
    for each user it is shared with, so other mail apps hide them. Run when the account is
    linked to the user, and only then, so a folder they hide later stays hidden.
    """

    execute_with_logging(
        lambda: _subscribe_standard_folders(account),
        title=_("Folder Subscription Error"),
        with_context=False,
        module="Mail",
    )


def _subscribe_standard_folders(account: str) -> None:
    client = get_account_client(account)
    with client.batch() as b:
        h = b.mail.mailbox.get(properties=["role", "isSubscribed"])

    updates = {
        mailbox["id"]: {"isSubscribed": True}
        for mailbox in (m.to_wire() for m in h.result.items)
        if (mailbox.get("role") or "").lower() in STANDARD_FOLDER_ROLES and not mailbox.get("isSubscribed")
    }
    if not updates:
        return

    with client.batch() as b:
        h = b.mail.mailbox.set(update=updates)

    invalidate_jmap_mailboxes_cache(account)
    if failed := h.result.not_updated:
        log_mail_error(_("Folder Subscription Error"), str(failed))


def rename_default_mailboxes(account: str) -> int:
    """Rename the account's default mailboxes from their server-assigned names.

    Returns the number of mailboxes renamed."""

    return execute_with_logging(
        lambda: _rename_default_mailboxes(account),
        title=_("Default Mailbox Rename Error"),
        user_message=_("Failed to rename default mailboxes for account {0}").format(frappe.bold(account)),
        with_context=False,
        module="Mail",
    )


def _rename_default_mailboxes(account: str) -> int:
    updates = {}
    for mailbox in get_cached_mailboxes(account):
        current_name, new_name = DEFAULT_MAILBOX_RENAMES.get(
            (mailbox.get("role") or "").lower(), (None, None)
        )
        if current_name is None or mailbox["name"] != current_name or current_name == new_name:
            continue

        updates[mailbox["id"]] = {
            "name": new_name,
            "role": mailbox["role"],
            "parentId": mailbox["parentId"],
            "sortOrder": mailbox["sortOrder"],
            "isSubscribed": mailbox["isSubscribed"],
        }

    if not updates:
        return 0

    client = get_account_client(account)
    result = chunked_set(client, lambda b, chunk: b.mail.mailbox.set(update=chunk), updates)
    invalidate_jmap_mailboxes_cache(account)

    if result.not_updated:
        errors = ", ".join(f"{id}: {format_set_error(error)}" for id, error in result.not_updated.items())
        raise ValueError(f"Failed to rename mailbox(es): {errors}")

    return len(updates)


def get_permission_query_condition(user: str | None = None) -> str | None:
    user = user or frappe.session.user
    accounts = get_user_jmap_accounts(user)
    if is_system_manager(user) or is_suite_admin(user):
        return hide_outranked_accounts(user, "`tabJMAP Account`.name", keep=accounts)

    if not accounts:
        return "1=0"

    return f"""`tabJMAP Account`.name in ({", ".join(frappe.db.escape(account) for account in accounts)})"""


def has_permission(doc: Document, ptype: str, user: str | None = None) -> bool:
    if doc.doctype != "JMAP Account":
        return False

    user = user or frappe.session.user

    if (is_system_manager(user) or is_suite_admin(user)) and doc.name not in outranked_accounts(user):
        return True

    if ptype in {"read", "select"}:
        return doc.name in get_user_jmap_accounts(user)

    return holds_account(doc.name, user)
