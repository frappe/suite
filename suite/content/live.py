"""Live updates: the realtime room each document's changes are published to.

A room's name is a keyed hash of the document, its lineage and a 150 s epoch,
so only a tab that opened or pulled lately can name it. When access to a
document changes, its rooms move, so a reader whose access ends drops out at
once. Publishing is best effort: a tab that misses a row finds the hole and
pulls, and one that hears nothing polls.
"""

import base64
import hashlib
import hmac
import secrets
import time
import zlib
from typing import TypedDict

import frappe
from frappe.query_builder import Table
from frappe.rate_limiter import rate_limit
from frappe.utils.password import get_encryption_key

from suite.content.tables import table

EPOCH_SECONDS = 150
INLINE_MAX = 32 * 1024
RAW_INLINE_MAX = 256 * 1024
COMPRESS_MIN_BYTES = 256
COMPRESS_LEVEL = 5


class Rooms(TypedDict):
    epoch: int
    keys: list[str]
    epoch_seconds: int
    server_time: float


def rooms(app: str, doc_id: str, lineage: str) -> Rooms:
    """Return the rooms a tab joins now, this epoch's and the next, with the server's clock to time them."""
    now = time.time()
    epoch = int(now // EPOCH_SECONDS)
    this_room = room_key(app, doc_id, lineage, epoch)
    next_room = room_key(app, doc_id, lineage, epoch + 1)
    return {
        "epoch": epoch,
        "keys": [this_room, next_room],
        "epoch_seconds": EPOCH_SECONDS,
        "server_time": now,
    }


def conversion_rooms(app: str, node: str) -> Rooms:
    """Return the rooms a tab waiting on `node`'s conversion joins to hear its outcome."""
    return rooms(app, node, "conversion")


def publish_conversion(app: str, node: str, state: str) -> None:
    """Tell the tabs waiting on `node` it was converted or refused, once that is committed."""
    publish(app, node, "conversion", "suite_collab_converted", {"state": state})


def room_key(app: str, doc_id: str, lineage: str, epoch: int) -> str:
    """Name the document's room for `epoch`, keyed by the site's secret so no tab can derive it."""
    site_key = get_encryption_key().encode()
    rooms_key = hmac.new(site_key, b"suite-collab-rooms", hashlib.sha256).digest()
    room_label = f"suite-collab-room|1|{app}|{doc_id}|{lineage}|{epoch}"
    generation = frappe.cache.get_value(generation_key(app, doc_id))
    if generation:
        room_label += f"|{generation}"

    digest = hmac.new(rooms_key, room_label.encode(), hashlib.sha256).digest()
    digest_text = base64.urlsafe_b64encode(digest).decode()
    return "sc:" + digest_text[:32]


def close_rooms(app: str, doc_id: str, lineage: str) -> None:
    """Move the document to new rooms and tell the tabs in the old one to pull.

    A tab that may still read gets the new rooms from its pull; one that may not is refused.
    """
    old_room = room_key(app, doc_id, lineage, int(time.time() // EPOCH_SECONDS))
    frappe.cache.set_value(generation_key(app, doc_id), secrets.token_hex(8))
    try:
        frappe.publish_realtime("suite_collab_ctl", {"lineage": lineage, "kind": "access"}, room=old_room)
    except Exception:
        pass


def generation_key(app: str, doc_id: str) -> str:
    return f"suite:collab-room-generation:{app}:{doc_id}"


def publish_row(
    app: str, doc_id: str, lineage: str, rev: int, schema: int, payload: bytes, *, restore: bool = False
) -> None:
    """Send a committed row to the live tabs, marked when it is a restore."""
    message: dict[str, object] = {"lineage": lineage, "rev": rev, "schema": schema}
    compressed = None
    if COMPRESS_MIN_BYTES <= len(payload) <= RAW_INLINE_MAX:
        compressor = zlib.compressobj(level=COMPRESS_LEVEL, wbits=-zlib.MAX_WBITS)
        compressed = compressor.compress(payload) + compressor.flush()

    if compressed is not None and len(compressed) < len(payload) and len(compressed) <= INLINE_MAX:
        message["z"] = base64.b64encode(compressed).decode()
    else:
        message["u"] = base64.b64encode(payload).decode() if len(payload) <= INLINE_MAX else None

    if restore:
        message["restore"] = True

    publish(app, doc_id, lineage, "suite_collab_row", message)


def publish_control(app: str, doc_id: str, lineage: str, **message: str | int) -> None:
    """Send a control message to the live tabs."""
    control_message = {"lineage": lineage, **message}
    publish(app, doc_id, lineage, "suite_collab_ctl", control_message)


def publish_change(app: str, doc_id: str, kind: str) -> None:
    """Tell live tabs of a hold, a release or room a compaction freed, so they pull as a polling tab would."""
    doc = Table(table(app, "doc"))
    lineage_rows = frappe.qb.from_(doc).select(doc.lineage).where(doc.id == doc_id).run()
    if lineage_rows:
        publish_control(app, doc_id, lineage_rows[0][0], kind=kind)


def publish(app: str, doc_id: str, lineage: str, event: str, message: dict) -> None:
    """Send `message` to this epoch's room, best effort."""
    epoch = int(time.time() // EPOCH_SECONDS)
    room_name = room_key(app, doc_id, lineage, epoch)
    try:
        frappe.publish_realtime(event, message, room=room_name)
    except Exception:
        pass


@frappe.whitelist(allow_guest=True, methods=["GET"])
@rate_limit(limit=300, seconds=60, ip_based=False, user_based=True)
def joinable() -> bool:
    """Whether sockets may join collab rooms, only while some app's collaboration is on."""
    from suite.content.editors import editors
    from suite.content.log import enabled

    return any(enabled(app) for app in editors())
