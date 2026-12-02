import gzip
import os
import zlib

from frappe.tests import UnitTestCase

from suite.content import zipped


def compressible(length: int) -> bytes:
    words = [b"cell", b"value", b"=SUM(A1:B2)", os.urandom(3)]
    return b"".join(words[index % len(words)] for index in range(length // 4))[:length]


class TestZipped(UnitTestCase):
    def test_crc32_combine_matches_the_crc_of_the_joined_bytes(self):
        for length in (0, 1, 7, 1000, 2**20 + 3):
            first, second = os.urandom(41), os.urandom(length)
            combined = zipped.crc32_combine(zlib.crc32(first), zlib.crc32(second), length)
            self.assertEqual(combined, zlib.crc32(first + second), length)

    def test_a_stored_copy_reads_back_as_plain_gzip(self):
        state = compressible(200_000)

        self.assertEqual(gzip.decompress(zipped.gzipped(state)), state)

    def test_joined_gzips_the_head_state_and_tail_as_one_member(self):
        cases = [
            (b"head", compressible(300_000), b"tail" * 1000),
            (b"\x00\x00\x00\x02{}", os.urandom(70_000), b"\x00\x00\x00\x00"),
            (b"", b"x", b""),
        ]
        for head, state, tail in cases:
            body = zipped.joined(head, zipped.gzipped(state), tail)

            self.assertEqual(zlib.decompress(body, wbits=31), head + state + tail)
            decompressor = zlib.decompressobj(wbits=31)
            decompressor.decompress(body)
            self.assertTrue(decompressor.eof)
            self.assertEqual(decompressor.unused_data, b"")

    def test_a_member_another_writer_made_is_not_joined(self):
        self.assertIsNone(zipped.joined(b"head", gzip.compress(compressible(10_000)), b"tail"))
