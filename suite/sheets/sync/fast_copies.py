"""A big sheet's fast file: the formula engine's own bytes of its newest saved copy, which a browser opens much faster.

It is a stored file that can be lost without harm: the saved copy is the sheet, and a browser without the file uses that.
"""

import io

import frappe
from frappe import storage

from suite.sheets.sync.upgrades import APPLY_VERSION

DOCTYPE = "Sheet Fast Copy"


def keep(doc_id: str, rev: int, packed: bytes) -> None:
    """Store the gzipped file of the copy at `rev`, instead of the sheet's older one, and commit."""
    if not storage.enabled():
        return

    blob = storage.put_blob(io.BytesIO(packed), is_private=True, filename="sheet.fast")
    row = {
        "doctype": DOCTYPE,
        "doc_id": doc_id,
        "rev": rev,
        "apply_version": APPLY_VERSION,
        "blob": blob.name,
    }
    kept = frappe.get_doc(row).insert(ignore_permissions=True)
    frappe.db.delete(DOCTYPE, {"doc_id": doc_id, "name": ["!=", kept.name]})
    frappe.db.commit()


def blob_of(doc_id: str, rev: int) -> str | None:
    """Answer the stored file of the copy at `rev`, when there is one that this site's code can open."""
    return frappe.db.get_value(
        DOCTYPE, {"doc_id": doc_id, "rev": rev, "apply_version": APPLY_VERSION}, "blob"
    )


def stored(doc_id: str, rev: int) -> frappe._dict | None:
    """Answer where the bytes of the copy's file are kept: its driver and key."""
    name = blob_of(doc_id, rev)
    return name and frappe.db.get_value("File Blob", name, ("driver", "key"), as_dict=True)


def exists(doc_id: str, rev: int) -> bool:
    """Whether the copy at `rev` has a file that this site's code can open, with its bytes still there."""
    blob = stored(doc_id, rev)
    return bool(blob) and storage.get_driver(blob.driver).exists(blob.key, is_private=True)


def load(doc_id: str, rev: int) -> bytes | None:
    """Load the gzipped file of the copy at `rev`; None without one, or when its bytes are gone."""
    blob = stored(doc_id, rev)
    if not blob:
        return None

    try:
        with storage.get_driver(blob.driver).read(blob.key, is_private=True) as stream:
            return stream.read()
    except OSError:
        return None
