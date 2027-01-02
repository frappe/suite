import os
import shutil

import frappe
from frappe.utils import get_bench_path

from suite.store import get_data_base_path, get_search_base_path

_LEVELS_ABOVE_AN_ACCOUNT = 2
_REPLACE_TRIES = 10


def execute() -> None:
    """Relocate the data store and the search index from ``private/files`` to the site directory.

    Both used to live inside ``private/files``, which is for the files ``File`` records serve, so
    every files backup carried them. They now sit beside the blob store; the internal layout is
    unchanged.

    Runs before every patch that reads a store, since those look at the new location. A request or
    a job may still open an account there first, which creates it, so the stores are moved account
    by account. An account already at the new location keeps the data store it has there, which a
    process may hold open and which refills from the mail server. It keeps its old search index,
    because only messages new to the data store are indexed, so an emptied one would stay thin.
    """

    files_path = os.path.join(get_bench_path(), "sites", frappe.local.site, "private", "files")
    for name, new_path, keep_old in (
        ("data-store", get_data_base_path(), False),
        ("search-index", get_search_base_path(), True),
    ):
        old_path = os.path.join(files_path, name)
        if os.path.isdir(old_path) and not os.path.islink(old_path):
            _move(old_path, new_path, keep_old, _LEVELS_ABOVE_AN_ACCOUNT)


def _move(source: str, target: str, keep_old: bool, levels: int) -> None:
    """Move `source` to `target`, going `levels` down into a target that is already there.

    An account in both places keeps the one in `source` if `keep_old`, else the one in `target`.
    """

    try:
        os.rename(source, target)
        return
    except OSError:
        if not os.path.isdir(target):
            raise

    if levels:
        for name in os.listdir(source):
            if os.path.isdir(os.path.join(source, name)):
                _move(os.path.join(source, name), os.path.join(target, name), keep_old, levels - 1)
    elif keep_old:
        _replace(source, target)
        return

    shutil.rmtree(source, ignore_errors=True)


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
