import errno
import os
import shutil
from contextlib import suppress

import frappe
import tantivy
from frappe.utils import get_bench_path

from suite.store import get_data_base_path, get_search_base_path

_LEVELS_ABOVE_AN_ACCOUNT = 2
_REPLACE_TRIES = 10
_TARGET_HOLDS_FILES = (errno.EEXIST, errno.ENOTEMPTY)


def execute() -> None:
    """Relocate the data store and the search index from ``private/files`` to the site directory.

    Both used to live inside ``private/files``, which is for the files ``File`` records serve, so
    every files backup carried them. They now sit beside the blob store; the internal layout is
    unchanged.

    Runs before every patch that reads a store, since those look at the new location. A request or
    a job may still open an account there first, which creates it, so the stores are moved account
    by account. An account already at the new location keeps the data store it has there, which a
    process may hold open and which refills from the mail server. Of its two search indexes it keeps
    the fuller, because only messages new to the data store are indexed, so a thin one would stay
    thin. That is usually the old one, but the new one where an update was rolled back and retried.
    """

    files_path = os.path.join(get_bench_path(), "sites", frappe.local.site, "private", "files")
    for name, new_path, keep_fuller in (
        ("data-store", get_data_base_path(), False),
        ("search-index", get_search_base_path(), True),
    ):
        old_path = os.path.join(files_path, name)
        if os.path.isdir(old_path) and not os.path.islink(old_path):
            _move(old_path, new_path, keep_fuller, _LEVELS_ABOVE_AN_ACCOUNT)


def _move(source: str, target: str, keep_fuller: bool, levels: int) -> None:
    """Move `source` to `target`, going `levels` down into a target that is already there.

    An account in both places keeps the one in `target`, unless `keep_fuller` and `source` has more
    documents.
    """

    try:
        os.rename(source, target)
        return
    except OSError as error:
        if error.errno not in _TARGET_HOLDS_FILES:
            raise

    if levels:
        for name in os.listdir(source):
            path = os.path.join(source, name)
            if os.path.isdir(path) and not os.path.islink(path):
                _move(path, os.path.join(target, name), keep_fuller, levels - 1)
    elif keep_fuller and _count_documents(source) > _count_documents(target):
        _replace(source, target)
        return

    shutil.rmtree(source, ignore_errors=True)


def _count_documents(account_path: str) -> int:
    """How many documents the search indexes of one account hold; one that will not open holds none."""

    count = 0
    for entity in os.listdir(account_path):
        with suppress(Exception):
            count += tantivy.Index.open(os.path.join(account_path, entity)).searcher().num_docs
    return count


def _replace(source: str, target: str) -> None:
    """Put `source` in the place of `target`, which a running process may create again meanwhile.

    Raises if it never gets the place, with `source` untouched, so the next migrate tries again.
    """

    for tries_left in reversed(range(_REPLACE_TRIES)):
        shutil.rmtree(target, ignore_errors=True)
        try:
            os.rename(source, target)
            return
        except OSError:
            if not tries_left:
                raise
