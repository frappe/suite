import zlib

from frappe.tests import UnitTestCase

from suite.content import zipped


class TestZipped(UnitTestCase):
    def test_joined_gzips_the_head_state_and_tail_as_one_member(self):
        incompressible = zlib.compress(bytes(range(256)) * 4000 + b"".join(b"%d" % n for n in range(40_000)))
        cases = [
            (b"head", b"cell value =SUM(A1:B2)" * 20_000, b"tail" * 1000),
            (b"\x00\x00\x00\x02{}", incompressible, b"\x00\x00\x00\x00"),
            (b"", b"x", b""),
        ]
        for head, state, tail in cases:
            stored = zipped.deflated(state, zipped.STORED_LEVEL)

            decompressor = zlib.decompressobj(wbits=16 + zlib.MAX_WBITS)
            frame = decompressor.decompress(zipped.joined(head, state, stored, tail))

            self.assertEqual(frame, head + state + tail)
            self.assertEqual((decompressor.eof, decompressor.unused_data), (True, b""))
