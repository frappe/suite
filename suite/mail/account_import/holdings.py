"""What an import holds while it may read its source again: its directory, with the archive and
what was extracted from an upload, the upload itself, and what it signs in with: the provider
password, token, key or OAuth sign-in, and the secret of an OAuth client the person entered."""

import contextlib
import functools
import os
import shutil

import frappe
from frappe.model.document import Document
from frappe.utils.password import remove_encrypted_password, set_encrypted_password
from redis.exceptions import RedisError

from suite.mail.account_import import uploads
from suite.mail.account_import.records import DOCTYPE
from suite.mail.account_import.sources import FILE_SOURCES

DELETING = ".deleting-"
SECRETS = ("password", "client_secret")
DELETE_TIMEOUT = 60 * 60


def get_directory(name: str, *, create: bool = False) -> str:
    """Where an import keeps its archive and what it extracted from an upload: outside
    ``private/files``, so no backup carries it."""

    directory = frappe.get_site_path("private", "account_imports", name)
    if create:
        os.makedirs(directory, exist_ok=True)
    return directory


def has_source(row: Document | frappe._dict) -> bool:
    """Whether the import still holds what it reads with: its upload, or what it signs in with,
    whose masked stand-in the row keeps for as long as Suite keeps it."""

    return bool(row.get("file") if row.get("source") in FILE_SOURCES else row.get("password"))


def keep_secret(name: str, secret: str) -> None:
    """Keeps what the import signs in with, encrypted, in place of what it kept before."""

    set_encrypted_password(DOCTYPE, name, secret, "password")
    frappe.db.set_value(DOCTYPE, name, "password", "*" * len(secret), update_modified=False)


def forget_source(name: str) -> None:
    """Deletes what an import held: its archive, its upload with the files extracted from it, and
    what it signed in with, with the row's masked stand-in for each secret, which is as long as
    it was. A service account's key written for a step goes with the directory.

    The import's directory is moved aside at once and deleted once the transaction ends, so no
    lock is held while a large tree is deleted: by a job of its own when a web request ends it, so
    the request does not wait for the disk. When the queue cannot take that job, ``expire``
    deletes the directory instead. A deletion cut short never leaves part of the directory where
    a later run would take it for whole: ``expire`` finds what is left, and deletes a directory
    already moved aside as it is.
    """

    directory = get_directory(name)
    if DELETING in name:
        shutil.rmtree(directory, ignore_errors=True)
        return
    deleting = f"{directory}{DELETING}{frappe.generate_hash(length=8)}"
    with contextlib.suppress(FileNotFoundError):
        os.rename(directory, deleting)
    if frappe.request:
        try:
            frappe.enqueue(
                shutil.rmtree,
                timeout=DELETE_TIMEOUT,
                enqueue_after_commit=True,
                path=deleting,
                ignore_errors=True,
            )
        except (RedisError, frappe.QueueOverloaded):
            frappe.log_error(title="Mail account import files left for the hourly clean-up")
    else:
        delete = functools.partial(shutil.rmtree, deleting, ignore_errors=True)
        frappe.db.after_commit.add(delete)
        frappe.db.after_rollback.add(delete)
    for secret in SECRETS:
        remove_encrypted_password(DOCTYPE, name, secret)
    frappe.db.set_value(DOCTYPE, name, dict.fromkeys(SECRETS), update_modified=False)
    uploads.forget(name)
