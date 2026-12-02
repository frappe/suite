"""The open frame's base gzipped once, and each open's frame gzipped around it without zipping the base again.

The stored copy is a whole gzip member whose deflate stream ends on a byte boundary, an empty last block
after it. An open compresses only the frame's head and its rows, and joins them around the stored stream
into one member, whose CRC it combines from the parts'. A copy is keyed on the sha of the state it holds,
so an open never answers a copy of another base.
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
SYNC_MARK = b"\x00\x00\xff\xff"
EMPTY_LAST_BLOCK = b"\x03\x00"
CRC_POLY = 0xEDB88320


def deflated(data: bytes, level: int, *, last: bool) -> bytes:
    """Raw-deflate `data` to a byte boundary, closed with a last block when `last`."""
    compressor = zlib.compressobj(level, zlib.DEFLATED, -zlib.MAX_WBITS)
    stream = compressor.compress(data) + compressor.flush(zlib.Z_SYNC_FLUSH)
    if last:
        stream += compressor.flush(zlib.Z_FINISH)

    return stream


def gzip_trailer(crc: int, length: int) -> bytes:
    """Answer a gzip member's trailer: the data's CRC and its length mod 2^32."""
    return struct.pack("<II", crc, length & 0xFFFFFFFF)


def gzipped(state: bytes) -> bytes:
    """Gzip `state` as one member that `joined` can open up, and `gzip.decompress` reads as is."""
    stream = deflated(state, STORED_LEVEL, last=True)
    return GZIP_HEAD + stream + gzip_trailer(zlib.crc32(state), len(state))


def multiplied_mod_poly(left: int, right: int) -> int:
    """Multiply two polynomials over GF(2) modulo the CRC-32 polynomial, in its reflected form."""
    product = 0
    bit = 1 << 31
    while left:
        if left & bit:
            product ^= right
            left ^= bit

        bit >>= 1
        right = (right >> 1) ^ CRC_POLY if right & 1 else right >> 1

    return product


def crc32_combine(first_crc: int, second_crc: int, second_length: int) -> int:
    """Answer the CRC-32 of two byte strings joined, from each one's CRC and the second's length."""
    shift = 1 << 31
    square = 1 << 30
    for _ in range(3):
        square = multiplied_mod_poly(square, square)

    while second_length:
        if second_length & 1:
            shift = multiplied_mod_poly(square, shift)

        second_length >>= 1
        square = multiplied_mod_poly(square, square)

    return multiplied_mod_poly(shift, first_crc) ^ second_crc


def opened_up(stored: bytes) -> tuple[memoryview, int, int] | None:
    """Split a member `gzipped` wrote into its open stream, CRC and length; None for any other member."""
    ends_open = stored.endswith(SYNC_MARK + EMPTY_LAST_BLOCK, 0, len(stored) - 8)
    if not stored.startswith(GZIP_HEAD) or not ends_open:
        return None

    crc, length = struct.unpack("<II", stored[-8:])
    stream = memoryview(stored)[len(GZIP_HEAD) : -8 - len(EMPTY_LAST_BLOCK)]
    return stream, crc, length


def joined(head: bytes, stored: bytes, tail: bytes) -> bytes | None:
    """Gzip `head`, the state in `stored` and `tail` as one member; None when `stored` can't be opened up."""
    parts = opened_up(stored)
    if parts is None:
        return None

    stream, state_crc, state_length = parts
    crc = crc32_combine(zlib.crc32(head), state_crc, state_length)
    crc = zlib.crc32(tail, crc)
    length = len(head) + state_length + len(tail)
    return b"".join(
        (
            GZIP_HEAD,
            deflated(head, FRAME_LEVEL, last=False),
            stream,
            deflated(tail, FRAME_LEVEL, last=True),
            gzip_trailer(crc, length),
        )
    )


def load(app: str, doc_id: str, sha: bytes) -> bytes | None:
    """Load the document's stored copy of the state whose sha is `sha`, None when it has none."""
    zipped = Table(table(app, "zipped"))
    found = (
        frappe.qb.from_(zipped)
        .select(zipped.gz)
        .where(zipped.doc_id == doc_id)
        .where(zipped.sha256 == Unhex(sha.hex()))
        .run()
    )
    if not found:
        return None

    return bytes(found[0][0])


def store(app: str, doc_id: str, state: bytes) -> None:
    """Gzip `state` and keep it as the document's one stored copy, committed, under the control row's lock;
    a purged log gets none."""
    stored = gzipped(state)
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
        {"doc_id": doc_id, "sha256": Unhex(sha.hex()), "gz": Unhex(stored.hex()), "created": now_datetime()},
    ).run()
    frappe.db.commit()


def store_base(app: str, doc_id: str) -> None:
    """Store a gzipped copy of the base the document opens from now, when it has one."""
    snapshot = read(app, doc_id)
    if snapshot is None or not snapshot.checkpoint:
        return

    store(app, doc_id, snapshot.checkpoint)
