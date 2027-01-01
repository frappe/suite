"""Supported product-facing Drive workflows.

`suite.drive` is the only Python interface into Drive for code outside
`suite/drive/`. Import it as `from suite import drive`. Callers never import
`suite.drive._core`, `suite.drive.doctype`, or a Drive DocType controller, and
never write a `Drive *` table themselves: every byte charged to a root must go
through one of the workflows below so that `Drive Root.used_bytes` stays the
one source of truth (ARCHITECTURE.md, rules 2.2, 3.2, and 5.5).

## Content apps

A content app declares one `ContentTypeSpec` and registers it through the
`drive_content_types` hook. Its document controller inherits `DriveContent`,
which supplies the node id, the node title, `drive_check`, `drive_touch`, and
`drive_take_version`, and refuses a document with no node. Drive owns the
title, the grants, the lifecycle, the versions, the comments, and the byte
charge; the app owns the body.

The sixteen calls an app makes are `check`, `throw_again`, `touch`, `take_version`,
`create_document`, `import_document`, `copy`, `adopt_media`, `get_node`, `read_file`,
`stream_file`, `push_preview`, `comment_threads`, `has_blank_old_comment`, `install_threads`,
and `taken_file`. Nothing lower flows from an app to Drive. The `ContentTypeSpec` callbacks flow the other
way, when Drive asks an app to work with its own document body. Each one
imports its workflow inside the call, so importing `suite.drive` for byte
accounting alone does not load the node, preview, and imaging modules.

## Producers

A producer is a job that holds bytes of its own and files them in Drive with
no user in the loop: Meet publishing a finished recording. It makes two calls.
`ensure_folder` answers the caller's folder of a given title below a parent,
creating it once. `store_file` stores the bytes as a private blob, creates the
file node under a free title, charges the root, and consumes the storage
reservation the producer charged those bytes to in advance, all in one step.
Both run as the Frappe session user, so a job sets the owner with
`frappe.set_user` around them.

A producer can also hand out access it controls: Meet sharing a document into
a call. `create_link` mints an ordinary share link on a node, with a required
expiry, and answers its grant id and token. The producer delivers the token to
the people it chooses; they present it like any other link. `rotate_link`
replaces the token, so only holders of the new one keep access, and
`revoke_link` deletes the link. All three run as the session user, need MANAGE
on the node, and apply every share-link rule of §5.9: Edit at most, refused
while the workspace does not allow public links, recorded in the node's
activity, and announced to the node's live documents. The producer revokes the
link when its reason ends; the expiry ends it if the producer cannot.

`create_document` writes the node and the document in one transaction and
links them reciprocally. Both sides are set once and never change, so a
document with no node cannot exist. `copy` runs the app's `duplicate` factory,
copies the document's media one node per blob, and hands the app the old-to-new
node map through `remap_media`. `adopt_media` is the same media step for a
paste: it brings named media under one document, sharing blobs, and answers the
id remapping the app applies to its own body.

`import_document` is the fourth create shape of §10.1: a foreign file becoming a
content document. It runs the app's `import_from_file` factory, which reads the
source bytes back through `read_file` because only the app can parse its own
format and no app may read a `Drive Node` blob itself. The source file is left
exactly as it was: an import is neither a move nor a copy.

## Errors

Every workflow raises a `DriveError` subclass. They are caught by type, not by
message, and every documented subclass is exported here so an app can catch
one refusal, or the base class to catch them all, without reaching below this
package. `DriveError` subclasses `frappe.ValidationError` and carries an
`http_status_code`, so an unhandled one still aborts the request with the
right status.

| Error | Raised when |
|---|---|
| `DriveNotFound` | the root, root pair, reservation key, or node does not exist |
| `DriveOverQuota` | the admission UPDATE would push `used_bytes` past the effective quota |
| `DriveStorageUnmeasured` | a combined Mail and Drive check can't run yet: Mail usage or the site allowance isn't measured, and measuring it now failed, or failed in the last minute; a `DriveOverQuota` |
| `DriveForbidden` | the caller's role at the node is below the one the workflow needs |
| `DriveConflict` | a reservation exists with different values, names another root, or a resize runs in the wrong direction; a content type is unregistered, invalid, or already linked to another node |
| `DriveLinkExpired` | the share link a caller presents has expired or been revoked |
| `DriveLocked` | a share link needs its password, or the caller's password guess was wrong |
| `frappe.ValidationError` | an argument is malformed: a negative or non-integer byte count, an empty key, a key longer than 140 characters |

## Transactions

Every reservation workflow runs inside its own SQL savepoint and rolls that
savepoint back on any failure, so a refused call leaves the counter, the
reservation row, and the caller's own writes in the state they had on entry.
None of them commits: they join the caller's transaction, and the caller
decides when to commit. A caller that must not keep a reservation on failure
therefore needs no compensation step of its own.

A caller that opens its own savepoint around a Drive workflow rolls it back
through `rollback_savepoint(savepoint, error)`, not through
`frappe.db.rollback(save_point=...)`. Drive workflows take `FOR UPDATE` locks,
so any of them can be the InnoDB deadlock victim, and InnoDB rolls the victim's
whole transaction back including its savepoints. The bare call then fails with
"SAVEPOINT does not exist" and that second error replaces the
`QueryDeadlockError` the caller has to retry on. The helper keeps the original
error and resets the handle with a full rollback; every other failure keeps the
narrow rollback unchanged. This is the same helper every Drive workflow uses.

Ordering, which callers must respect to stay deadlock-free:

1. `User`, when Drive provisions or archives a Personal Root.
2. The tree lock: the root `Drive Node` row of every tree the workflow writes,
   in id order. Every workflow that writes a tree takes it before any other
   row of that tree, so two writes to one tree queue at the root. A comment
   and a pushed or rendered preview skip it: each locks one node and then
   only rows of that node, so it never waits for a second tree row while it
   holds one.
3. The tree's other `Drive Node` rows: an ancestry chain top-down, then a
   subtree. Grant, version, preview and comment rows follow their node.
4. The `Drive Root` row (through its root pair), then the
   `Drive Storage Reservation` row.

A caller that takes its own locks in the same transaction takes them in that
order: `User`, then its own tables, then Drive. A content app editing a linked
body calls `lock_content_for_edit` before locking that body's row; Drive
version restores take the node lock before calling back into the app.

Conversion locks its row, then the node, then the tree, against rule 2 and
against Drive→app callbacks; a Drive write that takes the tree lock and then
that node (a trash, a purge, a version restore) can deadlock with it, and
InnoDB rolls one back, pinned by
`test_a_conversion_rolled_back_by_a_purge_deadlock_loses_nothing_and_the_run_goes_on`
and `test_a_purge_rolled_back_by_a_conversion_deadlock_writes_nothing_and_goes_through_again`.
A comment or a preview locks the node alone (rule 2), so it only waits.

Drive's HTTP and WebDAV write requests run at READ COMMITTED
(`framework.begin_drive_write`). Under REPEATABLE READ the range reads and
range updates of a tree write also lock the gaps beside the rows they touch,
and those gaps reach into the neighbouring rows of other trees, so two writes
to two different trees could deadlock with no row in common. READ COMMITTED
takes no gap locks; the tree lock is what keeps a sibling title unique.

A reservation is bound to its root when it is created and never moves. The
binding survives archiving: pass `root=None` to `grow`, `reduce`, and
`release` and Drive resolves the bound root itself. This is what keeps a
recording that started before its owner was offboarded charged to the archived
root rather than to a same-email replacement root.

## Permissions

The reservation workflows are byte accounting, not access control. They do not
check the session user and they do not require one: `create_storage_reservation`
and its siblings run under whatever user the caller has set, including a
background job. The caller owns the decision that the reservation may be made.

`refuse_shared_row`, `refuse_shared_linked_rows`, and
`refuse_shared_child_rows` exist for the expand phase only. An app whose
permission hooks are still its own has to refuse a `DocShare` the same way this
package does after activation, because Frappe widens both a denied row check and
a list predicate with shared names. The three differ in where the node lives:
on the shared row itself, on a node column the shared row carries, and on the
parent document a shared child row points at.

The content workflows do check. `check`, `create_document`,
`import_document`, `copy`, `adopt_media`, `read_file`, `stream_file`, `touch`, `take_version`,
`push_preview`, `comment_threads`, and `install_threads` build the caller's
principals from the current Frappe session and this request's `X-Drive-Links`
header, then run the same point check every other Drive workflow runs. A caller never constructs
principals itself and never composes partial steps.

`ensure_personal_root` refuses `Guest` and `Administrator` by returning `None`
rather than raising, and returns `None` for any user it will not provision:
a Suite Guest gets a My Drive only when `quota_bytes` gives the storage limit
an Admin chose for them.
`personal_root_for` returns `None` when the user has no Active Personal Root,
which is what an offboarded user looks like.

## Performance

| Workflow | Cost |
|---|---|
| `personal_root_for` | one indexed read of `Drive Root (kind, user, state)` |
| `root_locations` | one read of the caller's Active roots joined to their nodes, plus a READ check on each |
| `ensure_personal_root` | the same read; on a miss, one `User` row lock plus three inserts |
| `get_storage_usage` | the root-pair read plus one `SUM(reserved_bytes)` on the `root` index |
| `get_storage_reservation` | one primary-key read, no lock |
| `create` / `grow` / `reduce` / `release` | two locking row reads and one counter UPDATE; no table scan |
| `bind_legacy_storage_reservation` | the same, plus one read to detect an already-bound row |
| `legacy_node` | one primary-key read of `Drive Legacy Route` |
| `node_url` | one primary-key read of the node's kind |
| `node_owner` | one primary-key read of the node's owner |
| `get_node` | one primary-key read of the node, one READ check, and one read of its owner as a person |
| `ensure_folder` | one indexed read of the parent's children; on a miss, one folder create under the parent-chain lock |
| `record_visit` | one READ check and one upsert of the caller's `Drive Recent` row |
| `store_file` | one pass over the bytes to hash and store them, then one file create under the parent-chain lock |
| `create_link` / `rotate_link` / `revoke_link` | one grant write under the tree lock, one activity row, and one access announcement to the node's live documents |

On a Suite Cloud site, the first addition that finds Mail usage or the site
allowance unmeasured first measures it: one Mail provider round trip, made
before Drive locks the site's storage row and every `Drive Root`. It still runs
inside the caller's transaction, after any node or root lock the workflow took.

No workflow scans `Drive Node`. Every one is bounded work per call, so a
migration or a per-request caller can run them in a loop. They hold row locks
until the caller commits, so a caller must not keep a Drive transaction open
across a network call.
"""


def administration_usage() -> list[dict]:
    """Read root accounting for authorized cross-product administration."""
    from suite.suite_core.administration import require_admin

    require_admin()
    from suite.drive._core.quota import administration_usage as read

    return read()


def set_user_active(user: str, *, active: bool) -> str | None:
    """Archive or restore the same personal root during Suite's authorized User lifecycle.

    Takes the User identity lock before root-node/root metadata locks. Explicit grants,
    retained versions and trash remain unchanged. No new root is substituted on reactivation.
    A Suite Guest without a My Drive has none to change, and the answer is None.
    """
    from suite.suite_core.administration import require_admin

    require_admin()
    from suite.drive._core.roots import set_user_active as transition

    return transition(user, active=active)


def list_shared_drives() -> list[dict]:
    """List active Shared Drives for site administration."""
    from suite.suite_core.administration import require_admin

    require_admin()
    from suite.drive._core.offboarding import shared_drives

    return shared_drives()


def preview_user_transfer(user: str, to_user: str | None = None, to_drive: str | None = None) -> dict:
    """Preview retained bytes and destination inheritance without exposing content bodies."""
    from suite.suite_core.administration import require_admin

    require_admin()
    from suite.drive._core.offboarding import preview

    return preview(user, to_user, to_drive, _principals())


def transfer_user_drive(
    user: str, to_user: str | None, to_drive: str | None, fingerprint: str, *, confirm_access: bool
) -> dict:
    """Move up to fifty retained top-level subtrees and report per-item outcomes.

    The caller's transaction commits successful items. Failures roll back only
    their subtree; a fresh preview/retry includes remaining items, preserving
    stable links, versions, explicit grants and still-deleted trash.
    """
    from suite.suite_core.administration import require_admin

    require_admin()
    from suite.drive._core.offboarding import transfer

    return transfer(user, to_user, to_drive, fingerprint, _principals(), confirm_access=confirm_access)


from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from typing import IO, TYPE_CHECKING, NoReturn, TypedDict

from suite.drive._core.activity import MessageActor, MessageApp
from suite.drive._core.content import (
    ContentTypeSpec,
    DriveContent,
    Satellite,
)
from suite.drive._core.errors import (
    DriveConflict,
    DriveError,
    DriveForbidden,
    DriveLinkExpired,
    DriveLocked,
    DriveNotFound,
    DriveOverQuota,
    DriveStorageUnmeasured,
    rollback_savepoint,
)
from suite.drive._core.people import IN_DIRECTORY_SQL, MAX_MENTIONS, PersonOnNode
from suite.drive._core.principals import Agent, agent_columns, stored_agent
from suite.drive._core.quota import (
    bind_legacy_storage_reservation,
    create_storage_reservation,
    get_storage_reservation,
    get_storage_usage,
    grow_storage_reservation,
    reduce_storage_reservation,
    release_storage_reservation,
)
from suite.drive._core.roles import COMMENT, EDIT, MANAGE, READ, UPLOAD
from suite.drive._core.roots import (
    personal_root_for,
)
from suite.drive._core.roots import (
    provision_personal_root as ensure_personal_root,
)
from suite.drive.http.node_shape import NodeShape

if TYPE_CHECKING:
    from contextlib import AbstractContextManager

    from werkzeug.datastructures import FileStorage
    from werkzeug.wrappers import Response


class ShareLink(TypedDict):
    """A share link a producer minted: its grant id, which it keeps, and its token, which it hands out."""

    grant: str
    token: str


def check(node: str, role: int) -> str | None:
    """Raise unless the caller holds `role` at `node`, Active above READ; answer the node's content doctype."""
    from suite.drive._core.access import require
    from suite.drive._core.content import _refuse_trashed_write
    from suite.drive._core.nodes import _node

    row = _node(node)
    require(row, role, _principals())
    _refuse_trashed_write(row, role)
    return row.content_doctype


def throw_again(refusal: Exception) -> NoReturn:
    """Throw `refusal` as a Drive route answers it, so an app's route that calls Drive answers the same."""
    from suite.drive.http.routes import throw_again as _throw_again

    _throw_again(refusal)


def create_document(
    parent: str,
    title: str,
    *,
    content_doctype: str,
    from_node: str | None = None,
    is_template: bool = False,
) -> str:
    """Create one content node and its document in a single transaction."""
    from suite.drive._core.nodes import create_document as _create_document

    return _create_document(
        _principals(),
        parent,
        title,
        content_doctype=content_doctype,
        from_node=from_node,
        is_template=is_template,
    )


def create_file(
    parent: str,
    title: str,
    *,
    blob: str,
    size: int,
    mime: str,
    content_modified: datetime | int | float | str | None = None,
) -> str:
    """Create one private blob-backed file, already stored, and charge its root.

    `blob` names bytes this call did not just store: a cross-product caller
    reaching this facade holds no bound upload session of its own (§8.4's
    binding is a Drive-internal detail), so the id necessarily arrived some
    other way. That is the same provenance §11.2's client door has, so this
    facade makes the same proof `create` does: the caller must already be
    able to read a node or version that holds `blob` (`_require_readable_blob`).
    """
    from suite.drive._core.nodes import create_file as _create_file

    return _create_file(
        _principals(),
        parent,
        title,
        blob=blob,
        size=size,
        mime=mime,
        content_modified=content_modified,
        _client_named_blob=True,
    )


def list_versions(node: str, *, cursor: str | None = None, limit: int | None = None) -> dict:
    """Page one readable node's versions, newest sequence first (§9.1)."""
    from suite.drive._core.nodes import DEFAULT_PAGE_SIZE
    from suite.drive._core.versions import list_versions as _list_versions

    return _list_versions(
        _principals(), node, cursor=cursor, limit=DEFAULT_PAGE_SIZE if limit is None else limit
    )


def read_version(node: str, seq: int) -> IO[bytes]:
    """Answer one readable node's version `seq` as its stored bytes."""
    from suite.drive._core.versions import read_version as _read_version

    return _read_version(_principals(), node, seq)


def copy(node: str, parent: str, *, title: str | None = None) -> str:
    """Copy one readable tree, sharing blobs but no authority and no history."""
    from suite.drive._core.nodes import copy as _copy

    return _copy(_principals(), node, parent, title=title)


def import_document(parent: str, title: str, *, content_doctype: str, from_node: str) -> str:
    """Create one content document from an ordinary file's bytes, in one transaction."""
    from suite.drive._core.nodes import import_document as _import_document

    return _import_document(
        _principals(),
        parent,
        title,
        content_doctype=content_doctype,
        from_node=from_node,
    )


def resolve_share_link(token: str) -> dict:
    """Answer which node one share-link token addresses (§6.2).

    The share-link page, `suite/www/drive_link.py`, is the one caller. It runs
    outside Drive, so it comes through this interface rather than reaching into
    the engine, and it needs exactly this much: the node id, and enough of the
    grant to render a page when the token is unknown or expired.

    No role is checked and no password is asked for. Resolution says which node
    a link addresses; whether the holder may read it is decided on every
    following request from the token they present. A link whose node is in
    Trash resolves to nothing until the node is restored (§6.10).
    """
    from suite.drive._core.access import resolve_link

    return resolve_link(token)


def notify_user(
    user: str,
    subject: str,
    *,
    detail: str | None = None,
    node: str | None = None,
    names: Sequence[str] = (),
    path: str | None = None,
    about: str | None = None,
    actor: MessageActor | None = None,
    app: MessageApp | None = None,
) -> None:
    """Add a private inbox message in the caller's transaction. Linking a node grants no access.

    The bell's Notifications panel lists it with Drive's own notifications. `subject` may hold
    `{0}`, `{1}` slots that the panel fills from `names` and shows in bold. A message opens the
    node when the reader can read it, otherwise `path`, a page of this site. `actor` puts the
    sender's picture on the row and `app` the badge of the product it is from. `about` names what
    the message is about, so its product can mark it read with `read_messages_about` once the
    reader has acted on it elsewhere.
    """
    from suite.drive._core.activity import notify_user as _notify_user

    _notify_user(
        user,
        subject,
        detail=detail,
        node=node,
        names=names,
        path=path,
        about=about,
        actor=actor,
        app=app,
    )


def read_messages_about(user: str, about: str) -> int:
    """Mark read the user's unread inbox messages added with this `about`; answer how many.

    Reads the user's unread messages once, in the caller's transaction.
    """
    from suite.drive._core.activity import read_messages_about as _read_messages_about

    return _read_messages_about(user, about)


def node_url(node: str) -> str:
    """Answer the browser address of one node, for a link the server sends.

    Server code that sends a node link builds it here, so the link matches the
    router (unified frontend spec §14.5). A folder or a root gives
    `/drive/f/<id>` and every other kind `/d/<id>`. No role is checked, and an
    unknown node raises `DriveNotFound`.
    """
    from suite.drive._core.nodes import node_url as _node_url

    return _node_url(node)


def download_disposition(filename: str) -> dict[str, str]:
    """Answer the `Content-Disposition` parameters that name a download `filename`, for any title: an ASCII
    `filename`, and the full name in `filename*` when it is not ASCII."""
    from suite.drive.http.routes import _disposition_names

    return _disposition_names(filename)


def get_node(node: str) -> NodeShape:
    """Answer one node the caller can read, as a Drive write answers it: `GET nodes/{node}` with no expansion."""
    from suite.drive._core.nodes import get
    from suite.drive.http.shapes import node_shape

    return node_shape(get(_principals(), node))


def node_owner(node: str) -> str:
    """Answer the user who owns one node. No role is checked; an unknown node raises `DriveNotFound`."""
    from suite.drive._core.nodes import node_owner as _node_owner

    return _node_owner(node)


def node_title(node: str) -> str:
    """Answer the title of one node. No role is checked; an unknown node raises `DriveNotFound`."""
    from suite.drive._core.nodes import node_title as _node_title

    return _node_title(node)


def legacy_node(old_id: str) -> str:
    """Answer the node id a pre-migration Drive id names now.

    An old Drive Team id answers the folder the team became, through `Drive
    Legacy Route`; every other old id is returned unchanged, because Build kept
    each `File` name as its node id. The answer may name no node: pass it to
    `node_url`, which raises `DriveNotFound` for one. No role is checked.
    """
    from suite.drive._core.nodes import legacy_node as _legacy_node

    return _legacy_node(old_id)


def read_file(node: str) -> tuple[IO[bytes], str]:
    """Answer one readable file node's bytes as a stream, with its mime type."""
    from suite.drive._core.nodes import read_file as _read_file

    return _read_file(_principals(), node)


def stream_file(node: str, *, as_attachment: bool) -> Response:
    """Answer one readable file node's bytes as an HTTP response, Range and all.

    The bytes leave through the framework's `stream_blob`, so its content-type
    rules apply: HTML, SVG, XML and script always download, whatever the
    caller asks. `as_attachment` forces a download for anything else too.
    """
    from suite.drive._core.access import require
    from suite.drive._core.nodes import _node, stream_content

    row = _node(node)
    require(row, READ, _principals())
    return stream_content(row, as_attachment=as_attachment)


def adopt_media(document_node: str, media_nodes) -> dict[str, str]:
    """Bring named media under one content document and answer the id remapping."""
    from suite.drive._core.content import adopt_media as _adopt_media

    return _adopt_media(_principals(), document_node, media_nodes)


def refuse_shared_row(doctype: str, docname, ptype: str | None = None, user: str | None = None) -> None:
    """Refuse when a `DocShare` would grant one row a staged app guard denied."""
    from suite.drive.framework import refuse_shared_row as _refuse_shared_row

    _refuse_shared_row(doctype, docname, ptype, user)


def refuse_shared_linked_rows(doctype: str, node_field: str, user: str | None = None) -> None:
    """Refuse a staged app's list when a `DocShare` would reopen a linked row."""
    from suite.drive.framework import refuse_shared_linked_rows as _refuse_shared_linked_rows

    _refuse_shared_linked_rows(doctype, node_field, user)


def refuse_shared_child_rows(
    doctype: str,
    parent_doctype: str,
    parent_field: str,
    node_field: str,
    user: str | None = None,
) -> None:
    """Refuse a staged app's history list when a share reaches a linked parent."""
    from suite.drive.framework import refuse_shared_child_rows as _refuse_shared_child_rows

    _refuse_shared_child_rows(doctype, parent_doctype, parent_field, node_field, user)


def node_field(doctype: str) -> str:
    """Name the field of a registered content doctype that links each document to its node."""
    from suite.drive._core.content import spec_for

    return spec_for(doctype).node_field


def touch(doctype: str, docname: str) -> None:
    """Record that one content document's body changed now."""
    from suite.drive._core.content import touch as _touch

    _touch(_principals(), doctype, docname)


def lock_content_for_edit(node: str) -> None:
    """Lock a content document's Drive node and require EDIT before its app locks its body.

    The node lock precedes the content document lock, matching Drive version
    restore callbacks. The caller keeps this transaction open through its save.
    """
    from suite.drive._core.content import lock_for_edit as _lock_for_edit

    _lock_for_edit(_principals(), node)


def comment_threads(node: str) -> list[dict]:
    """Answer one document's threads in order as `{name, anchor, comments}`, comment ids only; needs READ."""
    from suite.drive._core.comments import comment_threads as _comment_threads

    return _comment_threads(_principals(), node)


def has_blank_old_comment(new_threads: list[dict]) -> bool:
    """Answer whether any old comment in `new_threads` stores as blank text."""
    from suite.drive._core.comments import has_blank_old_comment as _has_blank_old_comment

    return _has_blank_old_comment(new_threads)


def install_threads(node: str, anchors: dict[str, str], new_threads: list[dict]) -> list[str]:
    """Move threads and add old ones under the node's owner at their own times, telling no one; needs EDIT."""
    from suite.drive._core.comments import install_threads as _install_threads

    return _install_threads(_principals(), node, anchors, new_threads)


def people_on(node: str, users: Iterable[str] = ()) -> dict[str, PersonOnNode]:
    """Answer which of `users` and the people `node` names (its creator and grantees) can read it.

    For a picker on the node, so it needs COMMENT; only a manager also gets `is_blocked`.
    """
    from suite.drive._core.access import people_on as _people_on

    return _people_on(node, _principals(), users)


def take_version(
    node: str,
    *,
    kind: str = "auto",
    label: str | None = None,
    actor: str | None = None,
    agent: Agent | None = None,
    activity: bool = True,
    site_limit_only: bool = False,
) -> int:
    """Store a node's current bytes as an immutable version and return its seq; needs EDIT.

    `actor` credits someone other than the caller, as a sweep versioning other people's edits does,
    and `agent` names the agent that person worked through; an `agent` without an `actor` is ignored.
    `activity=False` records no edit, for a version the system keeps that nobody's edit made.
    `site_limit_only` counts the bytes against the whole site's limit only, not the owner's quota, for a
    version the system needs that the owner didn't ask for.
    """
    from suite.drive._core.versions import take_version as _take_version

    return _take_version(
        _principals(),
        node,
        kind=kind,
        label=label,
        actor=actor,
        agent=agent,
        activity=activity,
        site_limit_only=site_limit_only,
    )


def agent_for_request() -> Agent | None:
    """Name the agent this request works through for its user; None for a session or a key call naming none."""
    from suite.drive.framework import agent_for_request as _agent_for_request

    return _agent_for_request()


def check_history_reader(node: str) -> None:
    """Raise unless the caller may read the node's versions; a public reader may not."""
    from suite.drive._core.nodes import _node
    from suite.drive._core.versions import require_history_reader

    require_history_reader(_node(node), _principals())


def get_version(node: str, seq: int) -> dict:
    """Answer one version of a node the caller can read: its seq, kind, label, actor and creation."""
    from suite.drive._core.versions import get_version as _get_version

    row = _get_version(_principals(), node, seq)
    return {field: row[field] for field in ("seq", "kind", "label", "actor", "creation")}


def push_preview(node: str, image_bytes: bytes, mime: str) -> None:
    """Replace one content document's preview with an app-supplied image."""
    from suite.drive._core.previews import push_preview as _push_preview

    _push_preview(_principals(), node, image_bytes, mime)


def begin_drive_write() -> None:
    """Start a Drive write transaction at READ COMMITTED so tree writes take no gap locks."""
    from suite.drive.framework import begin_drive_write as _begin_drive_write

    _begin_drive_write()


def ensure_folder(parent: str, title: str) -> str:
    """Answer the caller's Active folder titled `title` below `parent`, creating it if absent.

    Only a folder the caller created is reused; one somebody else created with
    that title is theirs to share, so the new folder takes the free title
    (`Meet Recordings (2)`). Needs UPLOAD on `parent`.
    """
    from suite.drive._core.nodes import ensure_folder as _ensure_folder

    return _ensure_folder(_principals(), parent, title)


def record_visit(node: str) -> None:
    """Put `node` at the top of the caller's Recent, as opening it does. Needs READ on `node`."""
    from suite.drive._core.activity import visit

    visit(_principals(), node)


def store_file(
    parent: str,
    title: str,
    stream: IO[bytes],
    *,
    content_modified: datetime | int | float | str | None = None,
    reservation: str | None = None,
    read_only: bool = False,
) -> str:
    """Store bytes this process holds as a private file node below `parent`.

    For a producer that holds the bytes itself, with no browser upload and no
    blob a client could name: a background job publishing an artifact. The
    bytes are stored, deduplicated, and charged to the root in one call; the
    title is deduplicated the way §8.6 says. `reservation` names a storage
    reservation the caller charged these bytes to in advance; it is consumed
    in the same step, so the bytes never count twice against the root.
    Needs UPLOAD on `parent`.
    A read-only file keeps its original bytes while remaining movable and shareable.
    """
    from suite.drive._core.nodes import store_file as _store_file

    return _store_file(
        _principals(),
        parent,
        title,
        stream,
        content_modified=content_modified,
        reservation=reservation,
        read_only=read_only,
    )


def taken_file(file: str, *, into: str) -> AbstractContextManager[FileStorage]:
    """Hold the caller's own private, unattached File as an upload into node `into`; it is deleted once the block succeeds."""
    from suite.drive._core.upload import taken_file as _taken_file

    return _taken_file(_principals(), file, into=into)


def create_link(node: str, role: int, *, expires_on: datetime) -> ShareLink:
    """Mint a share link on `node` giving `role` until `expires_on`; answer its grant id and token. Needs MANAGE."""
    from suite.drive._core.access import grant

    return _share_link(grant(node, "$LINK", role, _principals(), expires_on=expires_on))


def rotate_link(grant: str) -> ShareLink:
    """Replace the token of the share link `grant`, keeping its role and expiry. Needs MANAGE."""
    from suite.drive._core.access import rotate_link as _rotate_link

    return _share_link(_rotate_link(grant, _principals()))


def revoke_link(grant: str) -> bool:
    """Delete the share link `grant`; answer False when it is already gone. Needs MANAGE.

    Only a link is revoked here: a grant to a person, a group or the public is left alone, answering False.
    """
    import frappe

    from suite.drive._core.access import revoke_grant

    principal = frappe.db.get_value("Drive Grant", grant, "principal")
    if principal is not None and not str(principal).startswith("$LINK:"):
        return False
    try:
        return revoke_grant(grant, _principals()) > 0
    except DriveNotFound:
        return False


def share_with_users(node: str, users: Iterable[str], role: int, *, downgrade: bool = False) -> list[str]:
    """Grant signed-in `users` Drive access on `node` at `role` (READ or EDIT). Needs MANAGE.

    Never overrides an explicit deny (NONE) for a user, and never writes a grant for someone who
    already holds `role`. With `downgrade=True` it lowers each user's own grant on `node` to `role`
    instead; what a folder or a group gives them stays. Those grants are read under the node's lock,
    so one given since the transaction's first read is lowered too. Returns the users whose grant was
    written.
    """
    import frappe
    from frappe import _
    from frappe.utils import get_datetime, now_datetime

    from suite.drive._core.access import (
        _lock_node_tree,
        _node_or_not_found,
        _point_state,
        grant,
        require_share,
    )
    from suite.drive._core.roles import NONE
    from suite.drive.framework import principals_for

    if role not in (READ, EDIT):
        frappe.throw(_("Drive share role must be Read or Edit"), frappe.ValidationError)

    caller = _principals()
    node_row = _node_or_not_found(node)
    require_share(node_row, caller)
    if downgrade:
        _lock_node_tree(node)

    me = frappe.session.user
    changed: list[str] = []
    seen: set[str] = set()
    for user in users:
        if not user or user in seen or user in (me, "Guest", "Administrator"):
            continue
        seen.add(user)
        if downgrade:
            own = frappe.db.get_value(
                "Drive Grant",
                {"node": node, "principal": user},
                ["role", "expires_on"],
                as_dict=True,
                for_update=True,
            )
            if not own or own.role <= role:
                continue
            if own.expires_on and get_datetime(own.expires_on) <= now_datetime():
                continue
        else:
            current_role, rows, _, _ = _point_state(node_row, principals_for(user).without_open())
            if current_role >= role or any(row.role == NONE and row.principal == user for row in rows):
                continue
        try:
            grant(node, user, role, caller, notify=False, tell_target=False)
        except frappe.ValidationError:
            continue
        changed.append(user)
    return changed


def _share_link(row: Mapping[str, object]) -> ShareLink:
    return {"grant": str(row["name"]), "token": str(row["principal"]).removeprefix("$LINK:")}


def root_locations() -> dict | None:
    """Answer the caller's Files locations, as `GET roots` does; `None` when Drive refuses, so the boot goes on.

    A guest, a caller with no Personal root, or a malformed root all refuse. `GET roots` still answers the refusal inside Drive.
    """
    import frappe

    from suite.drive._core.roots import discover

    try:
        return discover(_principals())
    except frappe.ValidationError:
        return None


def _principals():
    from suite.drive.framework import principals_for_request

    return principals_for_request()


__all__ = (
    "COMMENT",
    "EDIT",
    "IN_DIRECTORY_SQL",
    "MANAGE",
    "MAX_MENTIONS",
    "READ",
    "UPLOAD",
    "Agent",
    "ContentTypeSpec",
    "DriveConflict",
    "DriveContent",
    "DriveError",
    "DriveForbidden",
    "DriveLinkExpired",
    "DriveLocked",
    "DriveNotFound",
    "DriveOverQuota",
    "DriveStorageUnmeasured",
    "NodeShape",
    "PersonOnNode",
    "Satellite",
    "ShareLink",
    "administration_usage",
    "adopt_media",
    "agent_columns",
    "agent_for_request",
    "begin_drive_write",
    "bind_legacy_storage_reservation",
    "check",
    "comment_threads",
    "copy",
    "create_document",
    "create_file",
    "create_link",
    "create_storage_reservation",
    "ensure_folder",
    "ensure_personal_root",
    "get_node",
    "get_storage_reservation",
    "get_storage_usage",
    "get_version",
    "grow_storage_reservation",
    "has_blank_old_comment",
    "import_document",
    "install_threads",
    "legacy_node",
    "list_shared_drives",
    "list_versions",
    "node_field",
    "node_owner",
    "node_title",
    "node_url",
    "notify_user",
    "people_on",
    "personal_root_for",
    "preview_user_transfer",
    "push_preview",
    "read_file",
    "read_messages_about",
    "read_version",
    "record_visit",
    "reduce_storage_reservation",
    "refuse_shared_child_rows",
    "refuse_shared_linked_rows",
    "refuse_shared_row",
    "release_storage_reservation",
    "resolve_share_link",
    "revoke_link",
    "rollback_savepoint",
    "root_locations",
    "rotate_link",
    "set_user_active",
    "share_with_users",
    "store_file",
    "stored_agent",
    "stream_file",
    "take_version",
    "taken_file",
    "throw_again",
    "touch",
    "transfer_user_drive",
)
