import errno
import os
import re
import shutil
import tempfile
import unittest
from contextlib import contextmanager
from unittest import mock

import tantivy

from suite.suite_core.patches import (
    move_blob_store_out_of_files,
    move_blob_store_out_of_private,
    move_data_and_search_stores_out_of_files,
)


class MoveStorePatchTests:
    """Regression tests shared by the store relocation patches.

    The patches move (or drop) directories on disk, so each branch is exercised against a
    throwaway bench laid out in a temp directory: a populated move, a rerun after
    success, and a symlinked source.
    """

    module = None
    old_relative: tuple[str, ...] = ()
    store = "blob-store"

    SITE = "blob-store-patch-test-site"

    def setUp(self):
        self.bench_path = self.enterContext(tempfile.TemporaryDirectory())
        self.site_path = os.path.join(self.bench_path, "sites", self.SITE)
        self.old_path = os.path.join(self.site_path, *self.old_relative)
        self.new_path = os.path.join(self.site_path, self.store)
        os.makedirs(self.site_path)

        for name in (self.module.__name__, "suite.store"):
            frappe_mock = self.enterContext(mock.patch(f"{name}.frappe"))
            frappe_mock.local.site = self.SITE
            self.enterContext(mock.patch(f"{name}.get_bench_path", return_value=self.bench_path))

    def write_blob(self, base: str, *relative: str, content: bytes = b"x") -> None:
        path = os.path.join(base, *relative)
        os.makedirs(os.path.dirname(path))
        with open(path, "wb") as f:
            f.write(content)

    def read_blob(self, base: str, *relative: str) -> bytes:
        with open(os.path.join(base, *relative), "rb") as f:
            return f.read()

    def test_moves_populated_store_to_site_root(self):
        self.write_blob(self.old_path, "mail", "account%40example.com", "data.mdb", content=b"blob-bytes")

        self.module.execute()

        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(
            self.read_blob(self.new_path, "mail", "account%40example.com", "data.mdb"), b"blob-bytes"
        )

    def test_rerun_after_successful_move_is_a_noop(self):
        self.write_blob(self.old_path, "mail", "data.mdb", content=b"blob-bytes")
        self.module.execute()

        self.module.execute()

        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(self.read_blob(self.new_path, "mail", "data.mdb"), b"blob-bytes")

    def test_noop_when_nothing_to_migrate(self):
        self.module.execute()

        self.assertFalse(os.path.exists(self.new_path))

    def test_leaves_symlinked_store_alone(self):
        target = os.path.join(self.site_path, "blob-store-elsewhere")
        self.write_blob(target, "mail", "data.mdb", content=b"blob-bytes")
        os.makedirs(os.path.dirname(self.old_path), exist_ok=True)
        os.symlink(target, self.old_path)

        self.module.execute()

        self.assertTrue(os.path.islink(self.old_path))
        self.assertFalse(os.path.exists(self.new_path))
        self.assertEqual(self.read_blob(target, "mail", "data.mdb"), b"blob-bytes")


class MoveBlobStorePatchTests(MoveStorePatchTests):
    def test_drops_old_store_when_destination_exists(self):
        self.write_blob(self.old_path, "mail", "stale.mdb", content=b"stale")
        self.write_blob(self.new_path, "mail", "fresh.mdb", content=b"fresh")

        self.module.execute()

        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(os.listdir(os.path.join(self.new_path, "mail")), ["fresh.mdb"])
        self.assertEqual(self.read_blob(self.new_path, "mail", "fresh.mdb"), b"fresh")


class MoveBlobStoreOutOfFiles(MoveBlobStorePatchTests, unittest.TestCase):
    module = move_blob_store_out_of_files
    old_relative = ("private", "files", "blob-store")


class MoveBlobStoreOutOfPrivate(MoveBlobStorePatchTests, unittest.TestCase):
    module = move_blob_store_out_of_private
    old_relative = ("private", "blob-store")


class MoveDataStoreOutOfFiles(MoveStorePatchTests, unittest.TestCase):
    module = move_data_and_search_stores_out_of_files
    old_relative = ("private", "files", "data-store")
    store = "data-store"

    def test_an_account_opened_before_the_move_costs_no_other_account_its_store(self):
        self.write_blob(self.old_path, "mail", "opened", "data.mdb", content=b"old")
        self.write_blob(self.old_path, "mail", "untouched", "data.mdb", content=b"old")
        self.write_blob(self.new_path, "mail", "opened", "data.mdb", content=b"new")

        self.module.execute()

        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(self.read_blob(self.new_path, "mail", "untouched", "data.mdb"), b"old")
        self.assertEqual(self.read_blob(self.new_path, "mail", "opened", "data.mdb"), b"new")

    def test_a_link_inside_the_store_costs_nothing_where_it_points(self):
        elsewhere = os.path.join(self.site_path, "elsewhere")
        self.write_blob(elsewhere, "opened", "data.mdb", content=b"elsewhere")
        self.write_blob(self.new_path, "mail", "opened", "data.mdb", content=b"new")
        os.makedirs(self.old_path)
        os.symlink(elsewhere, os.path.join(self.old_path, "mail"))

        self.module.execute()

        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(self.read_blob(elsewhere, "opened", "data.mdb"), b"elsewhere")
        self.assertEqual(self.read_blob(self.new_path, "mail", "opened", "data.mdb"), b"new")


class MoveSearchIndexOutOfFiles(MoveStorePatchTests, unittest.TestCase):
    module = move_data_and_search_stores_out_of_files
    old_relative = ("private", "files", "search-index")
    store = "search-index"

    def setUp(self):
        super().setUp()
        self.held = []
        self.enterContext(mock.patch(f"{self.module.__name__}.write_lock", self.hold_lock))

    @contextmanager
    def hold_lock(self, name, *args):
        self.held.append(name)
        yield
        self.held.remove(name)

    def write_index(self, base: str, account: str, *addresses: str) -> None:
        path = os.path.join(base, "mail", account, "email_address")
        os.makedirs(path)
        schema = tantivy.SchemaBuilder().add_text_field("email", stored=True).build()
        writer = tantivy.Index(schema, path=path).writer(num_threads=1)
        for address in addresses:
            writer.add_document(tantivy.Document(email=address))
        writer.commit()
        writer.wait_merging_threads()

    def count_addresses(self, account: str) -> int:
        path = os.path.join(self.new_path, "mail", account, "email_address")
        return tantivy.Index.open(path).searcher().num_docs

    def test_an_account_in_both_places_keeps_its_fuller_index(self):
        self.write_index(self.old_path, "opened", "a@x.com", "b@x.com", "c@x.com")
        self.write_index(self.new_path, "opened", "d@x.com")
        self.write_index(self.old_path, "rolled-back", "a@x.com")
        self.write_index(self.new_path, "rolled-back", "b@x.com", "c@x.com")
        self.write_index(self.old_path, "tied", "a@x.com")
        self.write_index(self.new_path, "tied", "b@x.com")
        tied = os.stat(os.path.join(self.new_path, "mail", "tied")).st_ino
        self.write_index(self.old_path, "untouched", "a@x.com")

        self.module.execute()

        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(os.stat(os.path.join(self.new_path, "mail", "tied")).st_ino, tied)
        kept = {account: self.count_addresses(account) for account in ("opened", "rolled-back", "untouched")}
        self.assertEqual(kept, {"opened": 3, "rolled-back": 2, "untouched": 1})

    def test_an_index_created_again_during_the_move_does_not_cost_the_old_one(self):
        self.write_index(self.old_path, "opened", "a@x.com", "b@x.com")
        self.write_index(self.new_path, "opened", "c@x.com")
        account_path = os.path.join(self.new_path, "mail", "opened")
        rmtree = shutil.rmtree
        created_again = []

        def rmtree_then_create_again(path, **kwargs):
            rmtree(path, **kwargs)
            if path == account_path and not created_again:
                created_again.append(path)
                self.write_index(self.new_path, "opened", "c@x.com")

        with mock.patch("shutil.rmtree", rmtree_then_create_again):
            self.module.execute()

        self.assertEqual(created_again, [account_path])
        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(self.count_addresses("opened"), 2)

    def test_a_store_on_another_filesystem_stops_the_move_and_loses_nothing(self):
        self.write_index(self.old_path, "opened", "a@x.com", "b@x.com")
        self.write_index(self.new_path, "opened", "c@x.com")

        with mock.patch("os.rename", side_effect=OSError(errno.EXDEV, "Invalid cross-device link")):
            with self.assertRaises(OSError):
                self.module.execute()

        self.assertTrue(os.path.isdir(os.path.join(self.old_path, "mail", "opened", "email_address")))
        self.assertEqual(self.count_addresses("opened"), 1)

    def test_a_linked_index_does_not_take_the_place_of_a_real_one(self):
        self.write_index(self.site_path, "elsewhere", "a@x.com", "b@x.com")
        self.write_index(self.new_path, "opened", "c@x.com")
        linked_to = os.path.join(self.site_path, "mail", "elsewhere", "email_address")
        os.makedirs(os.path.join(self.old_path, "mail", "opened"))
        os.symlink(linked_to, os.path.join(self.old_path, "mail", "opened", "email_address"))

        self.module.execute()

        self.assertFalse(os.path.exists(self.old_path))
        self.assertEqual(self.count_addresses("opened"), 1)
        self.assertTrue(os.path.exists(os.path.join(linked_to, "meta.json")))

    def test_no_process_may_write_to_an_index_while_it_is_replaced(self):
        account = "a%40example.com"
        self.write_index(self.old_path, account, "a@x.com", "b@x.com")
        self.write_index(self.new_path, account, "c@x.com")
        rmtree = shutil.rmtree
        held_at_delete = {}

        def record_locks(path, **kwargs):
            held_at_delete[path] = list(self.held)
            rmtree(path, **kwargs)

        with mock.patch("shutil.rmtree", record_locks):
            self.module.execute()

        self.assertEqual(
            held_at_delete[os.path.join(self.new_path, "mail", account)],
            ["search-index:email_address:mail/a%40example.com"],
        )
        self.assertEqual(self.held, [])

    def test_an_index_that_will_not_open_stops_the_move_and_loses_nothing(self):
        self.write_index(self.old_path, "opened", "a@x.com", "b@x.com")
        self.write_index(self.new_path, "opened", "c@x.com")
        old_index = os.path.join(self.old_path, "mail", "opened", "email_address")
        with open(os.path.join(old_index, "meta.json"), "w") as f:
            f.write("unreadable")

        with self.assertRaisesRegex(RuntimeError, re.escape(old_index)):
            self.module.execute()

        self.assertTrue(os.path.isdir(old_index))
        self.assertEqual(self.count_addresses("opened"), 1)
