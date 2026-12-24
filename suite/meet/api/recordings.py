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
    failed_before = add_to_date(now_datetime(), days=-FAILED_RETENTION_DAYS)
    for doctype, query in (
        (
            "Meet Transcription Job",
            """
            SELECT job.name
            FROM `tabMeet Transcription Job` job
            LEFT JOIN `tabDrive Node` node ON node.name = job.artifact
            WHERE job.artifact IS NOT NULL AND job.artifact <> '' AND node.name IS NULL
            """,
        ),
        (
            "Meet Recording",
            """
            SELECT recording.name
            FROM `tabMeet Recording` recording
            LEFT JOIN `tabDrive Node` node ON node.name = recording.artifact
            LEFT JOIN `tabMeet Transcription Job` job ON job.capture = recording.name
            WHERE (recording.artifact IS NOT NULL AND recording.artifact <> '' AND node.name IS NULL)
               OR (recording.status = 'Captured' AND job.name IS NULL)
               OR (recording.status IN ('Failed', 'Cancelled') AND recording.modified < %(failed_before)s)
            """,
        ),
    ):
        for name in frappe.db.sql(query, {"failed_before": failed_before}, pluck=True):
            try:
                frappe.delete_doc(doctype, name, ignore_permissions=True)
            except Exception:
                frappe.db.rollback()
                frappe.log_error(title=f"Could not delete {doctype} {name}")
            frappe.db.commit()
