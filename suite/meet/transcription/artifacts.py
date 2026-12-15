"""Drive publication and capture grouping shared by video and transcript."""

from io import BytesIO

import frappe
from frappe.utils import get_datetime

from suite import drive


def capture_folder_title(capture, room_title, started_at):
    title = "".join(c for c in room_title if c not in "/\\\x00").strip()[:120] or "Meet"
    return f"{title} - {get_datetime(started_at).strftime('%Y-%m-%d %H-%M')} - {capture[:10]}"


def capture_folder(capture, drive_root, room_title, started_at, existing=None):
    if existing:
        return existing
    parent = drive.ensure_folder(drive_root, "Meet")
    return drive.ensure_folder(parent, capture_folder_title(capture, room_title, started_at))


def publish(job, text):
    recording = frappe.db.get_value(
        "Meet Recording",
        job.capture,
        ["capture_folder", "drive_home_folder"],
        as_dict=True,
    )
    drive_root = recording.drive_home_folder if recording else drive.personal_root_for(job.room_owner)
    if not drive_root:
        raise drive.DriveNotFound("The Room Owner has no Active Personal Drive root")
    callback_user = frappe.session.user
    existing = (recording.capture_folder if recording else None) or job.capture_folder
    try:
        frappe.set_user(job.room_owner)
        stream = BytesIO(text.encode("utf-8"))
        if existing:
            parent = existing
            artifact = drive.store_file(parent, "Original Transcript.txt", stream, read_only=True)
        else:
            artifact = drive.store_file(
                drive_root,
                "Original Transcript.txt",
                stream,
                folders=("Meet", capture_folder_title(job.capture, job.room_title, job.capture_started_at)),
                read_only=True,
            )
            parent = drive.get_node(artifact)["parent_node"]
    finally:
        frappe.set_user(callback_user)
    job.capture_folder = parent
    if recording and not recording.capture_folder:
        frappe.db.set_value("Meet Recording", job.capture, "capture_folder", parent, update_modified=False)
    return artifact


def reconcile_purged_artifact(job):
    if not job.artifact or frappe.db.exists("Drive Node", job.artifact):
        return
    job.update(
        {
            "status": "Deleted",
            "artifact": None,
            "capture_folder": None,
            "completed_segments": "[]",
            "recognition_hints": "{}",
            "manifest": "{}",
            "gaps": "[]",
            "lease_token_hash": None,
        }
    )
    job.save(ignore_permissions=True)
