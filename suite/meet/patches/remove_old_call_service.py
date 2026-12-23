import shutil

import frappe

from suite import drive

RATE_LIMITS = (
    "join_meeting_as_guest",
    "get_approved_guest_connection_details",
    "check_meeting_access",
    "join_meeting",
    "refresh_guest_sfu_token",
)


def close_unfinished() -> None:
    """Fail the recordings and transcripts the old recorder left open: nothing finishes them any more."""
    frappe.db.set_value(
        "Meet Transcription Job",
        {"status": ["in", ("Capturing", "Queued", "Processing")]},
        {"status": "Failed", "failure_code": "worker_lost"},
        update_modified=False,
    )
    frappe.db.commit()
    for name in frappe.get_all(
        "Meet Recording",
        filters={"status": ["not in", ("Ready", "Partial", "Failed", "Cancelled", "Captured")]},
        pluck="name",
    ):
        try:
            frappe.db.set_value(
                "Meet Recording",
                name,
                {"status": "Failed", "failure_code": "recorder_unavailable"},
                update_modified=False,
            )
            drive.release_storage_reservation(None, f"meet-recording:{name}")
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Could not close the unfinished Meet recording {name}")


def execute() -> None:
    close_unfinished()
    shutil.rmtree(frappe.get_site_path("private", "files", ".recording-uploads"), ignore_errors=True)
    frappe.delete_doc_if_exists("DocType", "E2EE Device Key")
    frappe.db.sql_ddl("DROP TABLE IF EXISTS `tabE2EE Device Key`")
    paths = [f"suite.meet.api.meeting.{name}" for name in RATE_LIMITS]
    frappe.db.delete("Rate Limit", {"method_path": ["in", paths]})
    for path in paths:
        frappe.cache.hdel("rate_limits", path)
