"""Content Share: one Drive document presented to a Meet Room's call.

Suite owns the share on both media backends (ADR 0017). A participant starts
it with a document they can edit; Suite mints a Drive share link as them, the
Call Grant, and hands its token only to admitted participants who ask through
`current`. When Drive refuses the link the share goes on without one and
participants rely on their own access. The Sharer's browser keeps the share
alive; `end_lapsed` ends a share that stops being kept alive. Ending revokes
the link, and banning a guest rotates it.
"""

import json
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import timedelta
from typing import Literal, NotRequired, TypedDict

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.utils import add_to_date, get_datetime, now_datetime
from frappe.utils.password import get_decrypted_password

from suite import drive
from suite.meet import guest_access, recorder_card
from suite.meet.api.meeting import _redact_guest_proof_from_request
from suite.meet.doctype.meet_room.meet_room import MeetRoom

Role = Literal["view", "edit"]
EndReason = Literal["stopped", "replaced", "sharer_left"]

ROLES: dict[str, int] = {"view": drive.READ, "edit": drive.EDIT}
SHAREABLE = ("Writer Document", "Sheet", "Presentation", "Drawing")
LINK_LIFETIME = timedelta(hours=4)
KEEP_ALIVE_LAPSE = timedelta(seconds=90)
EVENT = "meeting:content_share"
DOCTYPE = "Meet Content Share"
CHANGES_A_MINUTE = 30
READS_A_MINUTE = 120
KEEP_ALIVES_A_MINUTE = 10
change_limit = rate_limit(limit=CHANGES_A_MINUTE, seconds=60, ip_based=False, user_based=True)
keep_alive_limit = rate_limit(limit=KEEP_ALIVES_A_MINUTE, seconds=60, ip_based=False, user_based=True)
read_limit = rate_limit(limit=READS_A_MINUTE, seconds=60, ip_based=True, user_based=True)


class ContentShare(TypedDict):
    name: str
    version: int
    sharer: str
    sharer_name: str
    node: str
    content_doctype: str
    title: str
    role: Role
    granted: bool
    token: NotRequired[str | None]


class ContentShareActive(frappe.ValidationError):
    """Somebody else's share is on the stage, and the caller did not ask to replace it."""

    http_status_code = 409


class LinkStuck(frappe.ValidationError):
    """The Call Grant could not be revoked, so it can't be replaced by one at another role."""

    http_status_code = 409


@frappe.whitelist(methods=["POST"])
@change_limit
def start(meeting_id: str, node: str, role: str, replace: bool = False) -> ContentShare:
    """Put `node` on the stage, replacing the current share only when `replace` is set."""
    room = _locked_room(meeting_id)
    return _start_locked(room, _signed_in_participant(room), node, role, replace)


def _start_locked(room: MeetRoom, user: str, node: str, role: str, replace: bool) -> ContentShare:
    """Share `node` in the room the caller locked."""
    role = _role(role)
    content_doctype = drive.check(node, drive.EDIT)
    if content_doctype not in SHAREABLE:
        frappe.throw(_("This document can't be shared into a call"), frappe.ValidationError)

    if active := _active(room.name, lock=True):
        if not replace:
            raise ContentShareActive(_("{0} is already sharing").format(_name(active.sharer)))
        _require_controller(room, active, user)
        _end(room, active, "replaced", publish=False)

    expires_on = add_to_date(now_datetime(), seconds=LINK_LIFETIME.total_seconds())
    granted_users = _grant_members(node, room.get_members(), role)
    link = _mint(node, role, expires_on)
    share = frappe.get_doc(
        {
            "doctype": DOCTYPE,
            "meet_room": room.name,
            "status": "Active",
            "sharer": user,
            "node": node,
            "content_doctype": content_doctype,
            "title": drive.node_title(node),
            "role": role,
            "version": 1,
            "link_grant": link["grant"] if link else None,
            "link_token": link["token"] if link else None,
            "link_expires_on": expires_on,
            "granted_users": json.dumps(granted_users) if granted_users else None,
            "kept_alive_at": now_datetime(),
        }
    ).insert(ignore_permissions=True)
    _publish(room, share)
    return _view(share, with_token=True)


@frappe.whitelist(methods=["POST"])
@change_limit
def start_new(meeting_id: str, content_doctype: str, role: str, replace: bool = False) -> ContentShare:
    """Create a document of `content_doctype` in the caller's Meet folder, titled after the room, and share it.

    Locks follow Drive's order: the caller's Personal root is made first, which locks the User, then the
    room is locked and checked, then Drive's rows are written and the document shared under that lock.
    """
    _role(role)
    if content_doctype not in SHAREABLE:
        frappe.throw(_("This document can't be shared into a call"), frappe.ValidationError)
    user = frappe.session.user
    root = (drive.personal_root_for(user) or drive.ensure_personal_root(user)) if user != "Guest" else None
    room = _locked_room(meeting_id)
    user = _signed_in_participant(room)
    if active := _active(room.name, lock=True):
        if not replace:
            raise ContentShareActive(_("{0} is already sharing").format(_name(active.sharer)))
        _require_controller(room, active, user)
    if not root:
        frappe.throw(_("You have no Drive to keep the document in"), frappe.PermissionError)
    folder = drive.ensure_folder(root, _("Meet"))
    default_titles = {
        "Writer Document": _("Meeting document"),
        "Sheet": _("Meeting spreadsheet"),
        "Presentation": _("Meeting presentation"),
        "Drawing": _("Meeting whiteboard"),
    }
    title = room.title or default_titles.get(content_doctype, _("Meeting document"))
    try:
        node = drive.create_document(folder, title, content_doctype=content_doctype)
    except drive.DriveConflict as taken:
        if not taken.free_title:
            raise
        node = drive.create_document(folder, taken.free_title, content_doctype=content_doctype)
    return _start_locked(room, user, node, role, replace)


@frappe.whitelist(methods=["POST"])
@change_limit
def set_role(meeting_id: str, share: str, role: str) -> ContentShare:
    """Change what participants may do; the Sharer only. Participants receive a new token."""
    room = _locked_room(meeting_id)
    user = _signed_in_participant(room)
    current = _active_named(room.name, share)
    if current.sharer != user:
        frappe.throw(_("Only the person sharing can change this"), frappe.PermissionError)
    role = _role(role)
    if role != current.role:
        if not _revoke(current):
            raise LinkStuck(
                _("The link to this document can't be changed now. Stop sharing and share it again.")
            )
        expires_on = current.link_expires_on
        link = _mint(current.node, role, expires_on) if _before(expires_on) else None
        granted = _granted_users(current)
        if role == "edit":
            added = _grant_members(current.node, room.get_members(), "edit")
            if added:
                granted = list(dict.fromkeys([*granted, *added]))
        else:
            _grant_members(current.node, granted, "view", downgrade=True)
        current.role = role
        current.link_grant = link["grant"] if link else None
        current.link_token = link["token"] if link else None
        current.granted_users = json.dumps(granted) if granted else None
        current.version += 1
        current.save(ignore_permissions=True)
        _publish(room, current)
    return _view(current, with_token=True)


@frappe.whitelist(methods=["POST"])
@change_limit
def stop(meeting_id: str, share: str) -> None:
    """End the share; the Sharer, a host or a co-host."""
    room = _locked_room(meeting_id)
    user = _signed_in_participant(room)
    current = _active_named(room.name, share)
    _require_controller(room, current, user)
    _end(room, current, "stopped")


@frappe.whitelist(methods=["POST"])
@keep_alive_limit
def keep_alive(meeting_id: str, share: str) -> bool:
    """Answer whether the Sharer's share is still on the stage, keeping it there when it is.

    The caller is checked as the sharer of an Active share before the room lock is taken. The room
    is locked as every change to its share locks it, so a share that ends meanwhile is never kept
    alive, nor its card told again after the clear.
    """
    user = frappe.session.user
    if not frappe.db.exists(
        DOCTYPE, {"name": share, "meet_room": meeting_id, "status": "Active", "sharer": user}
    ):
        return False
    room = _locked_room(meeting_id)
    active = _active(room.name, lock=True)
    if not active or active.name != share or active.sharer != user:
        return False
    active.db_set("kept_alive_at", now_datetime(), update_modified=False)
    recorder_card.tell(room, _card(active))
    return True


@frappe.whitelist(allow_guest=True, methods=["POST"])
@read_limit
def current(
    meeting_id: str, guest_id: str | None = None, guest_session_token: str | None = None
) -> ContentShare | None:
    """Answer the share on the stage, with its token, to an admitted participant.

    A member not yet granted access is added to its list under the share's lock, so nobody opening it
    at the same moment is dropped, and nobody is given a role the Sharer has just changed. A request
    that has only read starts its transaction again first, so what it reads after the lock, the member's
    place in the room and the link's token included, is as new as the share.
    """
    _redact_guest_proof_from_request()
    if not frappe.db.exists("Meet Room", meeting_id):
        frappe.throw(_("You are not in this meeting"), frappe.PermissionError)
    room = frappe.get_doc("Meet Room", meeting_id)
    _participant(room, guest_id, guest_session_token)
    active = _active(room.name)
    if not active:
        frappe.local.response["data"] = None
        return None
    caller = frappe.session.user
    if caller not in ("Guest", active.sharer, *_granted_users(active)):
        if not frappe.db.transaction_writes:
            frappe.db.rollback()
        active = _active(room.name, lock=True)
        _signed_in_participant(frappe.get_doc("Meet Room", meeting_id))
        if not active:
            frappe.local.response["data"] = None
            return None
        granted = _granted_users(active)
        if caller not in (active.sharer, *granted):
            with _as_sharer(active.sharer):
                added = _grant_members(active.node, [caller], active.role)
            if added:
                active.granted_users = json.dumps([*granted, *added])
                active.db_set("granted_users", active.granted_users, update_modified=False)
    return _view(active, with_token=True)


def guest_banned(room: MeetRoom) -> None:
    """Rotate the active share's link so a banned guest's token stops working."""
    active = _active(room.name, lock=True)
    if not active or not active.link_grant:
        return
    with _as_sharer(active.sharer):
        try:
            link = drive.rotate_link(active.link_grant)
        except drive.DriveError:
            frappe.log_error(title="Meet content share ended: its link could not be rotated after a ban")
            _end(room, active, "stopped")
            return
    active.link_token = link["token"]
    active.version += 1
    active.save(ignore_permissions=True)
    _publish(room, active)


def end_lapsed() -> None:
    """End every share its Sharer stopped keeping alive; one that fails is logged and the rest still end."""
    cutoff = now_datetime() - KEEP_ALIVE_LAPSE
    for name, meeting_id in frappe.get_all(
        DOCTYPE,
        filters={"status": "Active", "kept_alive_at": ["<", cutoff]},
        fields=["name", "meet_room"],
        as_list=True,
    ):
        savepoint = f"lapse_{name}"
        frappe.db.savepoint(savepoint)
        try:
            _end_lapsed(name, meeting_id, cutoff)
        except Exception as error:
            drive.rollback_savepoint(savepoint, error)
            frappe.log_error(title=f"Meet content share {name} did not end")
        frappe.db.commit()


def end_for_room(room: MeetRoom) -> None:
    """End the room's share because its call ended."""
    if active := _active(room.name, lock=True):
        _end(room, active, "sharer_left")


def _end_lapsed(name: str, meeting_id: str, cutoff) -> None:
    room = _locked_room(meeting_id) if frappe.db.exists("Meet Room", meeting_id) else None
    share = frappe.get_doc(DOCTYPE, name, for_update=True)
    share.flags.ignore_links = room is None
    if share.status == "Active" and get_datetime(share.kept_alive_at) < cutoff:
        _end(room, share, "sharer_left", publish=room is not None)


def _locked_room(meeting_id: str) -> MeetRoom:
    room = frappe.get_doc("Meet Room", meeting_id)
    room.lock_for_update()
    return room


def _participant(room: MeetRoom, guest_id: str | None, guest_session_token: str | None) -> str:
    if frappe.session.user != "Guest":
        return _signed_in_participant(room)
    if not room.allow_guest or not frappe.get_cached_doc("Meet Settings").allow_guest:
        frappe.throw(_("You are not in this meeting"), frappe.PermissionError)
    lease = guest_access.authorize(room.name, guest_id or "", guest_session_token, statuses={"admitted"})
    return lease.guest_id


def _signed_in_participant(room: MeetRoom) -> str:
    user = frappe.session.user
    if user == "Guest" or not room.can_join(user) or user not in room.get_members():
        frappe.throw(_("You are not in this meeting"), frappe.PermissionError)
    return user


def _require_controller(room: MeetRoom, share, user: str) -> None:
    if share.sharer != user and not room.is_host_or_cohost(user):
        frappe.throw(_("Only the person sharing, a host or a co-host can do this"), frappe.PermissionError)


def _role(role: str) -> Role:
    if role not in ROLES:
        raise frappe.ValidationError(_("A shared document is either view or edit"))
    return "edit" if role == "edit" else "view"


def _active(meeting_id: str, *, lock: bool = False):
    name = frappe.db.get_value(
        DOCTYPE, {"meet_room": meeting_id, "status": "Active"}, "name", for_update=lock
    )
    return frappe.get_doc(DOCTYPE, name, for_update=lock) if name else None


def _active_named(meeting_id: str, share: str):
    active = _active(meeting_id, lock=True)
    if not active or active.name != share:
        frappe.throw(_("This document is no longer being shared"), frappe.DoesNotExistError)
    return active


def _mint(node: str, role: Role, expires_on) -> drive.ShareLink | None:
    try:
        return drive.create_link(node, ROLES[role], expires_on=expires_on)
    except drive.DriveForbidden:
        return None


def _revoke(share) -> bool:
    """Revoke the share's link as its Sharer; answer whether it is gone, logging when it is left to expire."""
    if not share.link_grant:
        return True
    with _as_sharer(share.sharer):
        try:
            drive.revoke_link(share.link_grant)
        except drive.DriveError:
            frappe.log_error(title="Meet content share link was left to expire")
            return False
    return True


def _end(room: MeetRoom | None, share, reason: EndReason, *, publish: bool = True) -> None:
    _revoke(share)
    share.status = "Ended"
    share.ended_at = now_datetime()
    share.end_reason = reason
    share.link_token = None
    share.save(ignore_permissions=True)
    if publish and room is not None:
        _publish(room, None)


@contextmanager
def _as_sharer(user: str) -> Iterator[None]:
    previous = frappe.session.user
    if previous == user:
        yield
        return
    frappe.set_user(user)
    try:
        yield
    finally:
        frappe.set_user(previous)


def _view(share, *, with_token: bool) -> ContentShare:
    view: ContentShare = {
        "name": share.name,
        "version": share.version,
        "sharer": share.sharer,
        "sharer_name": _name(share.sharer),
        "node": share.node,
        "content_doctype": share.content_doctype,
        "title": share.title or "",
        "role": share.role,
        "granted": _granted(share),
    }
    if with_token:
        view["token"] = (
            get_decrypted_password(DOCTYPE, share.name, "link_token", raise_exception=False)
            if _link_active(share)
            else None
        )
    return view


def _before(expires_on) -> bool:
    return not expires_on or get_datetime(expires_on) > now_datetime()


def _granted_users(share) -> list[str]:
    raw = share.get("granted_users")
    if not raw:
        return []
    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        return []
    return [str(u) for u in parsed] if isinstance(parsed, list) else []


def _grant_members(node: str, members: Iterable[str], role: Role, *, downgrade: bool = False) -> list[str]:
    try:
        return drive.share_with_users(node, members, ROLES[role], downgrade=downgrade)
    except drive.DriveError:
        return []


def _link_active(share) -> bool:
    return bool(share.link_grant) and _before(share.get("link_expires_on"))


def _granted(share) -> bool:
    """Whether the share granted access: either a live call link or per-user Drive grants."""
    return _link_active(share) or bool(_granted_users(share))


def _name(user: str) -> str:
    return frappe.get_cached_value("User", user, "full_name") or user


def _card(share) -> dict:
    return recorder_card.card(share.title, _name(share.sharer), share.content_doctype)


def _publish(room: MeetRoom, share) -> None:
    recorder_card.tell(room, _card(share) if share else None)
    payload = {"meeting_id": room.name, "share": _view(share, with_token=False) if share else None}
    for user in set(room.get_members()):
        frappe.publish_realtime(EVENT, payload, user=user, after_commit=True)
    if share is None or (room.allow_guest and frappe.get_cached_doc("Meet Settings").allow_guest):
        for lease in guest_access.list_admitted(room.name):
            frappe.publish_realtime(EVENT, payload, room=f"guest:{lease.guest_id}", after_commit=True)
