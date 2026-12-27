"""Downloads: one person's zip of Drive nodes, built in the background and kept for a day.

Asking for a download checks READ on each selected node and answers at once with
a Preparing row. A long-queue job then zips the nodes, and every folder's
subtree, into a private File Blob through the active storage driver. It checks
READ on every node it writes, and one unreadable node fails the whole zip
(Drive spec §11.2).

How the zip reaches its requester depends on where their access comes from.
Someone who reads every selected node through their own principals gets an
Inbox download: a notification links it when the job ends. A Guest, or anyone
whose access comes through a share link, gets a Page download: the page that
asked polls for it, and the row keeps the link credentials, because a browser
navigation to the zip carries no link header.

Sending the zip checks READ again on every node the job recorded, even one that
has moved since, with the requester's own principals and the recorded links. A
missing, trashed or unreadable member, or a revoked link, refuses the download.

A zip expires `DOWNLOAD_TTL` after it is ready. `purge_expired` fails downloads
whose job never finished and deletes expired rows and their notifications; the
storage garbage collector then deletes the unreferenced blob and its bytes.
"""

import dataclasses
import hashlib
import json
from collections.abc import Sequence
from datetime import timedelta
from uuid import uuid4

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import get_datetime, now_datetime

from suite.drive._core import archive
from suite.drive._core import nodes as node_core
from suite.drive._core.access import chain_ids
from suite.drive._core.changes import emit_for_users
from suite.drive._core.errors import (
    DriveConflict,
    DriveError,
    DriveNotFound,
    rollback_savepoint,
)
from suite.drive._core.principals import Principals, ticket_ok

DOWNLOAD_TTL = timedelta(hours=24)
BUILD_TIMEOUT_SECONDS = 60 * 60
STALLED_AFTER = timedelta(seconds=BUILD_TIMEOUT_SECONDS) + timedelta(minutes=15)
MAX_PREPARING_DOWNLOADS = 3
DOWNLOAD_FIELDS = (
    "name",
    "requester",
    "title",
    "status",
    "delivery",
    "nodes",
    "links",
    "members",
    "blob",
    "size",
    "expires_at",
    "error",
    "creation",
)
DOWNLOADABLE_KINDS = frozenset({"folder", "file", "document", "link"})

MEMBERS_SQL = f"""
    SELECT {node_core.NODE_FIELDS}
    FROM `tabDrive Node` n
    WHERE n.name IN %(nodes)s AND n.state = 'Active'
"""
DESCENDANTS_SQL = f"""
    SELECT {node_core.NODE_FIELDS}
    FROM `tabDrive Node` n
    WHERE n.root = %(root)s
      AND n.state = 'Active'
      AND n.path LIKE %(prefix)s
      AND NOT EXISTS (
          {{document_ancestor}}
      )
    ORDER BY CHAR_LENGTH(n.path), n.name
"""


def start(principals: Principals, nodes: Sequence[str]) -> frappe._dict:
    """Return the caller's zip of the selected nodes: one already asked for, or a new Preparing one.

    The job is queued after this request commits, so it always finds the row.
    """
    selected = [_selectable(principals, node) for node in nodes]
    if not selected:
        raise DriveConflict(_("Select at least one item to download"))
    own = without_links(principals)
    page = principals.user == "Guest" or not _all_readable(own, [row.name for row in selected])
    builder = _active_links(principals, selected) if page else own
    links = _link_credentials(builder) if page else None
    link_scope = _link_scope(builder) if page else None
    selection = _selection(selected, link_scope)
    savepoint = f"drive_download_start_{uuid4().hex[:12]}"
    frappe.db.savepoint(savepoint)
    try:
        frappe.db.get_value("User", principals.user, "name", for_update=True)
        if reused := _reusable(builder, selection):
            frappe.db.release_savepoint(savepoint)
            return reused
        _check_preparing(principals.user, link_scope)
        download_name = (
            frappe.get_doc(
                {
                    "doctype": "Drive Download",
                    "requester": principals.user,
                    "title": _zip_title(principals, selected),
                    "status": "Preparing",
                    "delivery": "Page" if page else "Inbox",
                    "nodes": json.dumps([node.name for node in selected]),
                    "selection": selection,
                    "links": links,
                    "expires_at": now_datetime() + DOWNLOAD_TTL,
                }
            )
            .insert(ignore_permissions=True)
            .name
        )
    except Exception as exc:
        rollback_savepoint(savepoint, exc)
        raise
    else:
        frappe.db.release_savepoint(savepoint)
    frappe.db.after_commit.add(lambda: queue_build(download_name, builder))
    return get(principals, download_name)


def get(principals: Principals, download: str) -> frappe._dict:
    """Return one of the caller's own downloads. Anyone else's is not found.

    Every Guest is one requester, so a Guest's download is reached by its
    name alone: 128 random bits that only the page that asked was given. A
    ready zip past its expiry answers Expired. One still Preparing after
    STALLED_AFTER lost its job and answers Failed, so a waiting page stops;
    `purge_expired` records that failure later.
    """
    row = frappe.db.get_value("Drive Download", download, DOWNLOAD_FIELDS, as_dict=True)
    if not row or row.requester != principals.user:
        raise DriveNotFound(_("Drive download {0} was not found").format(download))
    if row.status == "Ready" and row.expires_at and get_datetime(row.expires_at) <= now_datetime():
        row.status = "Expired"
    if is_stalled(row):
        row.update(status="Failed", error=stalled_error())
    return row


def is_stalled(row: frappe._dict) -> bool:
    """Whether a download is still Preparing long after its job should have ended."""
    return row.status == "Preparing" and get_datetime(row.creation) < now_datetime() - STALLED_AFTER


def stalled_error() -> str:
    return _("Drive took too long to prepare this download. Try again.")


def without_links(principals: Principals) -> Principals:
    """The caller's principals without the share links their request presented."""
    return dataclasses.replace(
        principals,
        open=tuple(principal for principal in principals.open if not principal.startswith("$LINK:")),
        link_tickets=(),
    )


def build(download: str, principals: Principals) -> None:
    """Background job: zip a download's nodes into a private blob, then notify its requester.

    A refusal or a fault fails this download alone. The worker commits the row
    and the notification together when the job returns.
    """
    row = frappe.db.get_value("Drive Download", download, DOWNLOAD_FIELDS, as_dict=True)
    if not row or row.status != "Preparing" or is_stalled(row):
        return
    savepoint = f"drive_download_{uuid4().hex[:12]}"
    frappe.db.savepoint(savepoint)
    try:
        members = _members(principals, frappe.parse_json(row.nodes))
        blob, size = archive.write_zip(principals, members)
        values = {
            "status": "Ready",
            "blob": blob,
            "size": size,
            "members": json.dumps([member.name for member in members]),
            "expires_at": now_datetime() + DOWNLOAD_TTL,
        }
    except DriveError as refusal:
        rollback_savepoint(savepoint, refusal)
        values = {"status": "Failed", "error": str(refusal)}
    except Exception as fault:
        rollback_savepoint(savepoint, fault)
        frappe.log_error("Drive: could not prepare a download", frappe.get_traceback())
        values = {"status": "Failed", "error": _("Drive could not prepare this download. Try again.")}
    _finish(row, values)


def ready_blob(principals: Principals, download: str) -> tuple[Document, str]:
    """Return a ready zip's blob and file name after rechecking READ on every member.

    A Page download is checked with the link credentials it was asked with, so
    revoking that link refuses it.
    """
    row = get(principals, download)
    if row.status != "Ready":
        raise DriveNotFound(_("This download has expired. Download the items again."))
    if not _all_readable(_holder(principals, row), frappe.parse_json(row.members) or []):
        raise DriveNotFound(_("An item in this download was moved, deleted or unshared. Download it again."))
    blob = frappe.db.exists("File Blob", {"name": row.blob, "status": "Ready", "is_private": 1})
    if not blob:
        raise DriveNotFound(_("This download is no longer available"))
    return frappe.get_doc("File Blob", blob), row.title


def purge_expired() -> int:
    """Fail stalled downloads, then delete expired ones and the notifications that point at them.

    Deleting a row drops the zip's last reference to its File Blob. The storage
    garbage collector deletes the blob and its bytes on its next daily run.
    """
    stalled = frappe.get_all(
        "Drive Download",
        filters={"status": "Preparing", "creation": ["<", now_datetime() - STALLED_AFTER]},
        fields=DOWNLOAD_FIELDS,
    )
    for row in stalled:
        _finish(row, {"status": "Failed", "error": stalled_error()})
    expired = frappe.get_all(
        "Drive Download",
        filters={"expires_at": ["<", now_datetime()]},
        fields=["name", "requester", "delivery"],
    )
    if not expired:
        return 0
    names = [row.name for row in expired]
    frappe.db.delete("Drive Notification", {"download": ["in", names]})
    frappe.db.delete("Drive Download", {"name": ["in", names]})
    emit_for_users({row.requester for row in expired if row.delivery == "Inbox"})
    return len(expired)


def queue_build(download: str, principals: Principals) -> None:
    """Push the build job; when that fails, fail the download at once.

    This runs after the request's commit, as `activity.queue_share_email` does:
    a Redis failure must not turn a committed request into a 500. So the failed
    row and its notification are committed here, or no one would.
    """
    try:
        frappe.enqueue(
            "suite.drive._core.downloads.build",
            queue="long",
            timeout=BUILD_TIMEOUT_SECONDS,
            download=download,
            principals=principals,
        )
    except Exception:
        frappe.logger("suite.drive").exception("Drive: could not queue download %s", download)
        row = frappe.db.get_value("Drive Download", download, DOWNLOAD_FIELDS, as_dict=True)
        _finish(
            row, {"status": "Failed", "error": _("Drive could not start preparing this download. Try again.")}
        )
        frappe.db.commit()


def _finish(row: frappe._dict, values: dict) -> None:
    """Record how a download ended. An Inbox download also tells its requester."""
    frappe.db.set_value("Drive Download", row.name, values)
    if row.delivery != "Inbox":
        return
    frappe.get_doc(
        {"doctype": "Drive Notification", "download": row.name, "to_user": row.requester, "read": 0}
    ).insert(ignore_permissions=True)
    emit_for_users((row.requester,))


def _all_readable(principals: Principals, nodes: Sequence[str]) -> bool:
    """Whether every node is Active and readable. No nodes is not readable."""
    rows = frappe.db.sql(MEMBERS_SQL, {"nodes": tuple(nodes)}, as_dict=True) if nodes else []
    return bool(nodes) and len(node_core._readable_rows(rows, principals)) == len(set(nodes))


ACTIVE_LINK_GRANTS_SQL = """
SELECT principal, password_hash
FROM `tabDrive Grant`
WHERE node IN %(chain)s
  AND principal IN %(principals)s
  AND role > 0
  AND (expires_on IS NULL OR expires_on > %(now)s)
"""

ACTIVE_DESCENDANT_LINK_GRANTS_SQL = """
SELECT g.principal, g.password_hash
FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node
WHERE n.root = %(root)s
  AND n.state = 'Active'
  AND n.path LIKE %(prefix)s
  AND NOT EXISTS (
      {document_ancestor}
  )
  AND g.principal IN %(principals)s
  AND g.role > 0
  AND (g.expires_on IS NULL OR g.expires_on > %(now)s)
"""


def _active_links(principals: Principals, selected: Sequence[frappe._dict]) -> Principals:
    """Keep only link credentials on the selected nodes' ancestry chains or folder subtrees."""
    link_principals = [principal for principal in principals.open if principal.startswith("$LINK:")]
    if not link_principals or not selected:
        return principals.without_links()
    chain = tuple({node_id for row in selected for node_id in chain_ids(row) if node_id})
    if not chain:
        return principals.without_links()
    now = now_datetime()
    principal_tuple = tuple(link_principals)
    rows = list(
        frappe.db.sql(
            ACTIVE_LINK_GRANTS_SQL,
            {"chain": chain, "principals": principal_tuple, "now": now},
            as_dict=True,
        )
    )
    descendant_sql = ACTIVE_DESCENDANT_LINK_GRANTS_SQL.format(
        document_ancestor=node_core.document_ancestor_sql("n.path")
    )
    for row in selected:
        if row.kind == "folder":
            rows.extend(
                frappe.db.sql(
                    descendant_sql,
                    {
                        "root": row.root,
                        "prefix": f"{row.path or '/'}{row.name}/%",
                        "principals": principal_tuple,
                        "now": now,
                    },
                    as_dict=True,
                )
            )
    presented = set(link_principals)
    hashes_by_principal: dict[str, set[str]] = {}
    for row in rows:
        if row.principal in presented and row.password_hash:
            hashes_by_principal.setdefault(row.principal, set()).add(row.password_hash)
    kept_tickets = tuple(
        (principal, exp, mac)
        for principal, exp, mac in principals.link_tickets
        if any(
            ticket_ok(principal.removeprefix("$LINK:"), pw_hash, exp, mac)
            for pw_hash in hashes_by_principal.get(principal, ())
        )
    )
    unlocked = {principal for principal, _, _ in kept_tickets}
    valid_open = {
        row.principal
        for row in rows
        if row.principal in presented and (not row.password_hash or row.principal in unlocked)
    }
    kept_open = tuple(
        principal
        for principal in principals.open
        if not principal.startswith("$LINK:") or principal in valid_open
    )
    return dataclasses.replace(principals, open=kept_open, link_tickets=kept_tickets)


def _link_scope(principals: Principals) -> tuple[str, ...]:
    """Canonical authorizing link principals for dedup and concurrency counting, without ticket expiry."""
    return tuple(sorted(principal for principal in principals.open if principal.startswith("$LINK:")))


def _link_credentials(principals: Principals) -> str:
    """The share links a request presented, as the JSON a Page download keeps."""
    links = sorted(principal for principal in principals.open if principal.startswith("$LINK:"))
    return json.dumps({"links": links, "tickets": sorted(map(list, principals.link_tickets))})


def _holder(principals: Principals, row: frappe._dict) -> Principals:
    """The caller's own principals, with the links a Page download was asked with."""
    own = without_links(principals)
    if not row.links:
        return own
    recorded = frappe.parse_json(row.links)
    return dataclasses.replace(
        own,
        open=(*own.open, *recorded["links"]),
        link_tickets=tuple(tuple(ticket) for ticket in recorded["tickets"]),
    )


def _selection(selected: list[frappe._dict], link_scope: tuple[str, ...] | None) -> str:
    """A digest of what a download holds and the links it may be read with."""
    key = json.dumps({"nodes": sorted(row.name for row in selected), "links": list(link_scope or ())})
    return hashlib.sha256(key.encode()).hexdigest()


def _reusable(principals: Principals, selection: str) -> frappe._dict | None:
    """The requester's live download of the same selection, so a second click builds nothing."""
    rows = frappe.get_all(
        "Drive Download",
        filters={
            "requester": principals.user,
            "selection": selection,
            "status": ["in", ("Preparing", "Ready")],
            "expires_at": [">", now_datetime()],
        },
        fields=DOWNLOAD_FIELDS,
        order_by="creation desc",
        limit=1,
    )
    if not rows:
        return None
    row = rows[0]
    if is_stalled(row):
        return None
    if row.status == "Ready":
        members = frappe.parse_json(row.members) or []
        if not _all_readable(principals, members) or not _all_readable(_holder(principals, row), members):
            return None
    elif row.links and not _all_readable(_holder(principals, row), frappe.parse_json(row.nodes) or []):
        return None
    return row


def _check_preparing(requester: str, link_scope: tuple[str, ...] | None) -> None:
    """Refuse a new download while the requester has too many being prepared.

    Every Guest is one requester, so Guests are counted per canonical set of authorizing links.
    """
    filters: dict[str, object] = {
        "requester": requester,
        "status": "Preparing",
        "creation": [">=", now_datetime() - STALLED_AFTER],
    }
    if requester == "Guest":
        rows = frappe.get_all("Drive Download", filters=filters, pluck="links")
        want = list(link_scope or ())
        count = sum(1 for raw in rows if (frappe.parse_json(raw) or {}).get("links", []) == want)
    else:
        count = frappe.db.count("Drive Download", filters)
    if count >= MAX_PREPARING_DOWNLOADS:
        raise DriveConflict(
            _("{0} downloads are already being prepared. Try again when one is ready.").format(
                MAX_PREPARING_DOWNLOADS
            )
        )


def _selectable(principals: Principals, node: str) -> frappe._dict:
    row = node_core.get(principals, node)
    if row.state != "Active" or row.kind not in DOWNLOADABLE_KINDS:
        raise DriveConflict(_("Only active Drive items can be downloaded"))
    return row


def _zip_title(principals: Principals, selected: list[frappe._dict]) -> str:
    """Name the zip after the one selected node, or after the folder the selection is in."""
    if len(selected) == 1:
        return f"{archive.segment(selected[0].title)}.zip"
    parents = {row.parent_node for row in selected}
    if len(parents) == 1:
        try:
            parent = node_core.get(principals, parents.pop())
        except DriveError:
            parent = None
        if parent and parent.kind == "folder":
            return f"{archive.segment(parent.title)}.zip"
    return f"{archive.segment(_('Suite download'))}.zip"


def _members(principals: Principals, nodes: Sequence[str]) -> list[frappe._dict]:
    """Every node the zip holds, each ancestor before its descendants."""
    members: dict[str, frappe._dict] = {}
    for node in nodes:
        row = _selectable(principals, node)
        members.setdefault(row.name, row)
        if row.kind == "folder":
            for descendant in _descendants(principals, row):
                members.setdefault(descendant.name, descendant)
    return sorted(members.values(), key=lambda row: len(row.path or ""))


def _descendants(principals: Principals, folder: frappe._dict) -> list[frappe._dict]:
    rows = frappe.db.sql(
        DESCENDANTS_SQL.format(document_ancestor=node_core.document_ancestor_sql("n.path")),
        {"root": folder.root, "prefix": f"{folder.path or '/'}{folder.name}/%"},
        as_dict=True,
    )
    if len(node_core._readable_rows(rows, principals)) != len(rows):
        raise DriveNotFound(_("An item in folder {0} cannot be read").format(folder.title))
    return rows
