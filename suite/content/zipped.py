"""The open frame's base compressed once, and each open's frame gzipped around it.

The stored copy is a raw deflate stream that ends on a byte boundary with no last block, so an open
compresses only the frame's head and its rows and joins them around it into one gzip member. A copy is keyed
on the sha of the state it holds, so an open never answers a copy of another base.
"""

import hashlib
import struct
import zlib

import frappe
from frappe.query_builder import Table
from frappe.utils import now_datetime

from suite.content.db import Unhex, insert_into
from suite.content.snapshot import read
from suite.content.tables import table

STORED_LEVEL = 6
FRAME_LEVEL = 1
GZIP_HEAD = b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\xff"


def deflated(data: bytes, level: int, *, last: bool = False) -> bytes:
    """Raw-deflate `data` to a byte boundary another stream can follow, or to its end when `last`."""
    compressor = zlib.compressobj(level, zlib.DEFLATED, -zlib.MAX_WBITS)
    return compressor.compress(data) + compressor.flush(zlib.Z_FINISH if last else zlib.Z_SYNC_FLUSH)


def joined(head: bytes, state: bytes, stored: bytes, tail: bytes) -> bytes:
    """Gzip `head`, `state` and `tail` as one member, with `stored` as the state's compressed bytes."""
    crc = zlib.crc32(tail, zlib.crc32(state, zlib.crc32(head)))
    length = len(head) + len(state) + len(tail)
    return b"".join(
        (
            GZIP_HEAD,
            deflated(head, FRAME_LEVEL),
            stored,
            deflated(tail, FRAME_LEVEL, last=True),
            struct.pack("<II", crc, length & 0xFFFFFFFF),
        )
    )


def load(app: str, doc_id: str, sha: bytes) -> bytes | None:
    """Load the compressed copy of the state whose sha is `sha`, None when the document has none."""
    zipped = Table(table(app, "zipped"))
    found = (
        frappe.qb.from_(zipped)
        .select(zipped.deflated)
        .where(zipped.doc_id == doc_id)
        .where(zipped.sha256 == Unhex(sha.hex()))
        .run()
    )
    if not found:
        return None

    return bytes(found[0][0])


def store(app: str, doc_id: str, state: bytes) -> None:
    """Compress `state` and keep it as the document's one stored copy, committed, under the control row's lock;
    a purged log gets none."""
    stored = deflated(state, STORED_LEVEL)
    sha = hashlib.sha256(state).digest()
    doc = Table(table(app, "doc"))
    unpurged = (
        frappe.qb.from_(doc).select(1).where(doc.id == doc_id).where(doc.mode != "purged").for_update().run()
    )
    if not unpurged:
        frappe.db.rollback()
        return

    zipped = Table(table(app, "zipped"))
    frappe.qb.from_(zipped).delete().where(zipped.doc_id == doc_id).run()
    insert_into(  # type: ignore[operator]  # frappe adds run() at runtime
        table(app, "zipped"),
        {
            "doc_id": doc_id,
            "sha256": Unhex(sha.hex()),
            "deflated": Unhex(stored.hex()),
            "created": now_datetime(),
        },
    ).run()
    frappe.db.commit()


def store_base(app: str, doc_id: str) -> None:
    """Store a compressed copy of the base the document opens from now, when it has one."""
    snapshot = read(app, doc_id)
    if snapshot is None or not snapshot.checkpoint:
        return

    store(app, doc_id, snapshot.checkpoint)
