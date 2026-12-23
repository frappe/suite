"""Completed recording artifacts belonging to the signed-in room owner."""

import frappe
from frappe import _
from frappe.utils import add_to_date, now_datetime

from suite import drive

FAILED_RETENTION_DAYS = 30


@frappe.whitelist()
def get_recordings() -> list[dict]:
    if frappe.session.user == "Guest":
        frappe.throw(_("Authentication required"), frappe.AuthenticationError)
    recordings = frappe.get_all(
        "Meet Recording",
        filters={
            "room_owner": frappe.session.user,
            "status": ["in", ["Ready", "Partial"]],
            "artifact": ["is", "set"],
        },
        fields=["name", "meet_room", "started_at", "artifact", "artifact_duration", "status"],
        order_by="started_at desc",
        limit=100,
    )
    visible = []
    for recording in recordings:
        try:
            drive.check(recording.artifact, 1)
        except drive.DriveError:
            continue
        visible.append(recording)
    if not visible:
        return []
    room_titles = {
        room.name: room.title
        for room in frappe.get_all(
            "Meet Room",
            filters={"name": ["in", list({recording.meet_room for recording in visible})]},
            fields=["name", "title"],
        )
    }
    for recording in visible:
        recording["room_title"] = room_titles.get(recording.meet_room)
    return visible


def delete_leftovers() -> None:
    """Delete recordings and transcripts whose file was purged from Drive, and recordings that failed long ago."""
    leftovers = [
        (doctype, name)
        for doctype in ("Meet Transcription Job", "Meet Recording")
        for name in frappe.db.sql(
            f"""
            SELECT kept.name
            FROM `tab{doctype}` kept
            LEFT JOIN `tabDrive Node` node ON node.name = kept.artifact
            WHERE kept.artifact IS NOT NULL AND kept.artifact <> '' AND node.name IS NULL
            """,
            pluck=True,
        )
    ]
    failed_before = add_to_date(now_datetime(), days=-FAILED_RETENTION_DAYS)
    leftovers += [
        ("Meet Recording", name)
        for name in frappe.get_all(
            "Meet Recording",
            filters={"status": ["in", ("Failed", "Cancelled")], "modified": ["<", failed_before]},
            pluck="name",
        )
    ]
    for doctype, name in leftovers:
        try:
            frappe.delete_doc(doctype, name, ignore_permissions=True)
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Could not delete {doctype} {name}")
