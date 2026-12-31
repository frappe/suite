import os
import shutil

import frappe
from frappe.utils import get_bench_path

from suite.store import get_data_base_path, get_search_base_path


def execute() -> None:
    """Relocate the data store and the search index from ``private/files`` to the site directory.

    Both used to live inside ``private/files``, which is for the files ``File`` records serve, so
    every files backup carried them. They now sit beside the blob store. Migrating is a directory
    move per store; the internal layout is unchanged.

    Best-effort: both are caches rebuilt on demand, so if the new directory already exists (an
    interrupted earlier run, or stores already created at the new location) the old directory is
    dropped rather than merged. Either way nothing is left behind in ``private/files``.
    """

    files_path = os.path.join(get_bench_path(), "sites", frappe.local.site, "private", "files")
    for name, new_path in (("data-store", get_data_base_path()), ("search-index", get_search_base_path())):
        old_path = os.path.join(files_path, name)
        if not os.path.isdir(old_path) or os.path.islink(old_path):
            continue

        if os.path.exists(new_path):
            shutil.rmtree(old_path, ignore_errors=True)
            continue

        os.rename(old_path, new_path)
