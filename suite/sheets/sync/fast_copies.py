"""A big sheet's fast file: the formula engine's own bytes of its newest saved copy, which a browser opens much faster.

It is a stored file that can be lost without harm: the saved copy is the sheet, and a browser without the file uses that.
"""

import io

import frappe
from frappe import storage

from suite.sheets.sync.upgrades import APPLY_VERSION

DOCTYPE = "Sheet Fast Copy"


def keep(doc_id: str, rev: int, packed: bytes | None) -> None:
    """Store the gzipped file of the copy at `rev`, if it has one, delete the sheet's older ones, and commit.

    The copy is in use already, so a file that can't be stored is logged and left out.
    """
    if packed is not None and storage.enabled():
        try:
            add(doc_id, rev, packed)
            frappe.db.commit()
        except Exception as failed:
            frappe.db.rollback()
            frappe.log_error(title="Sheets: no fast file", message=f"{doc_id}: {type(failed).__name__}")

    frappe.db.delete(DOCTYPE, {"doc_id": doc_id, "rev": ["<", rev]})
    frappe.db.commit()


def add(doc_id: str, rev: int, packed: bytes) -> None:
    """Store the file's bytes and the row that says which copy they are, in the caller's transaction."""
    blob = storage.put_blob(io.BytesIO(packed), is_private=True, filename="sheet.fast")
    row = {
        "doctype": DOCTYPE,
        "doc_id": doc_id,
        "rev": rev,
        "apply_version": APPLY_VERSION,
        "blob": blob.name,
    }
    frappe.get_doc(row).insert(ignore_permissions=True)


def forget(doc_id: str) -> None:
    """Delete the rows of the sheet's fast files, in the caller's transaction."""
    frappe.db.delete(DOCTYPE, {"doc_id": doc_id})


def stored(doc_id: str, rev: int) -> frappe._dict | None:
    """Answer where the bytes of the copy's file are kept, its driver and key, when this site's code can open it."""
    name = frappe.db.get_value(
        DOCTYPE, {"doc_id": doc_id, "rev": rev, "apply_version": APPLY_VERSION}, "blob"
    )
    return name and frappe.db.get_value("File Blob", name, ("driver", "key"), as_dict=True)


def exists(doc_id: str, rev: int) -> bool:
    """Whether the copy at `rev` has a file that this site's code can open, with its bytes still there."""
    blob = stored(doc_id, rev)
    if not blob:
        return False

    try:
        return storage.get_driver(blob.driver).exists(blob.key, is_private=True)
    except Exception:
        return False


def load(doc_id: str, rev: int) -> bytes | None:
    """Load the gzipped file of the copy at `rev`; None without one, or when its bytes can't be read."""
    blob = stored(doc_id, rev)
    if not blob:
        return None

    try:
        with storage.get_driver(blob.driver).read(blob.key, is_private=True) as stream:
            return stream.read()
    except Exception:
        return None
