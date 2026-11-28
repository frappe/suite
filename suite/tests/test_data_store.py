# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""``DataStore``'s write contracts: ``set_many`` reports which of a batch the store did not already
hold, decided inside the transaction that writes it, and ``update_many`` changes values inside one;
large values are kept compressed, and values written before that still read."""

import os
import shutil
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from enum import Enum

import msgpack

from suite.store.data_store import DataStore


class Thing(Enum):
    """An entity to scope test keys under; the store only reads `.value` off it."""

    THING = "thing"


class SetMany(unittest.TestCase):
    """``set_many`` — stores the batch, and says which of it the store had never held."""

    def setUp(self):
        # A directory per test: LMDB environments are cached per path for the life of the process.
        self.path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.path, ignore_errors=True)
        self.store = DataStore(base_path=self.path, namespace=("test", "data-store"))

    def test_every_key_of_a_fresh_batch_is_new(self):
        self.assertEqual(self.store.set_many(Thing.THING, {"a": 1, "b": 2}), {"a", "b"})

    def test_a_key_already_stored_is_not_new_again(self):
        self.store.set_many(Thing.THING, {"a": 1})

        self.assertEqual(self.store.set_many(Thing.THING, {"a": 2, "b": 3}), {"b"})

    def test_a_key_that_isnt_new_is_still_written(self):
        self.store.set_many(Thing.THING, {"a": 1})
        self.store.set_many(Thing.THING, {"a": 2})

        self.assertEqual(self.store.get(Thing.THING, "a"), 2)

    def test_an_empty_batch_stores_nothing_and_is_new_in_no_part(self):
        self.assertEqual(self.store.set_many(Thing.THING, {}), set())

    def test_only_one_of_two_writers_racing_on_a_key_is_told_it_was_new(self):
        # The race this contract exists to close. Checking before writing cannot settle it: both
        # writers look before either commits, both are told the key is new, and a caller that acts
        # on that — indexing a message's addresses, say — does it twice. Deciding inside the write
        # hands it to whichever transaction LMDB serializes first.
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda n: self.store.set_many(Thing.THING, {"a": n}), range(8)))

        self.assertEqual(sum("a" in result for result in results), 1)

    def test_a_racing_batch_is_split_between_its_writers(self):
        # Every key is claimed, and claimed once, however the writers interleave.
        batches = [{"a": 1, "b": 1}, {"b": 2, "c": 2}, {"c": 3, "a": 3}]

        with ThreadPoolExecutor(max_workers=3) as pool:
            results = list(pool.map(lambda batch: self.store.set_many(Thing.THING, batch), batches))

        claimed = [key for result in results for key in result]
        self.assertEqual(sorted(claimed), ["a", "b", "c"])


if __name__ == "__main__":
    unittest.main()


class Compression(unittest.TestCase):
    """Large values are kept compressed and read back as written; values from before still read."""

    def setUp(self):
        self.path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.path, ignore_errors=True)
        self.store = DataStore(base_path=self.path, namespace=("test", "compression"))

    def body(self, n: int) -> dict:
        return {"id": str(n), "html_body": "<p>release notes and lorem ipsum dolor</p>" * 400, "seen": 0}

    def test_a_large_value_reads_back_as_written(self):
        self.store.set(Thing.THING, "m", self.body(1))
        self.assertEqual(self.store.get(Thing.THING, "m"), self.body(1))

    def test_a_value_stored_before_compression_still_reads(self):
        legacy = msgpack.packb(self.body(2), use_bin_type=True)
        self.store._write(lambda txn: txn.put(self.store._db_key(Thing.THING, "old"), legacy))

        self.assertEqual(self.store.get(Thing.THING, "old"), self.body(2))

    def test_compressed_messages_take_a_fraction_of_the_room(self):
        for n in range(50):
            self.store.set(Thing.THING, str(n), self.body(n))
        packed = sum(len(msgpack.packb(self.body(n), use_bin_type=True)) for n in range(50))

        stored = self.store.get_total_value_size(Thing.THING)
        self.assertLess(stored, packed / 5, f"stored {stored} B for {packed} B packed")

    def test_one_field_is_read_without_the_rest(self):
        self.store.set_many(Thing.THING, {"m1": self.body(1), "m2": {"id": "2"}})

        self.assertEqual(self.store.get_field_many(Thing.THING, ["m1", "m2", "gone"], "seen"), {"m1": 0})


class UpdateMany(unittest.TestCase):
    def setUp(self):
        self.path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.path, ignore_errors=True)
        self.store = DataStore(base_path=self.path, namespace=("test", "update-many"))

    def test_concurrent_changes_to_one_value_all_land(self):
        self.store.set(Thing.THING, "m", {"keywords": []})

        def add(keyword: str):
            return self.store.update_many(
                Thing.THING, ["m"], lambda value: {**value, "keywords": [*value["keywords"], keyword]}
            )

        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(add, [f"k{n}" for n in range(40)]))

        self.assertEqual(
            sorted(self.store.get(Thing.THING, "m")["keywords"]), sorted(f"k{n}" for n in range(40))
        )

    def test_a_key_holding_nothing_is_passed_over(self):
        self.assertEqual(self.store.update_many(Thing.THING, ["gone"], lambda value: {"x": 1}), set())
        self.assertIsNone(self.store.get(Thing.THING, "gone"))


class SmallMap(DataStore):
    # A map a few megabytes big stands in for the 2 GiB one, so outgrowing it is cheap.
    DEFAULT_MAP_SIZE = 1024 * 1024


class MapGrowth(unittest.TestCase):
    def setUp(self):
        self.path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.path, ignore_errors=True)
        self.addCleanup(DataStore.close_all_envs)

    def fill(self, store: DataStore, prefix: str, megabytes: int) -> None:
        for n in range(megabytes * 4):
            store.set(Thing.THING, f"{prefix}{n}", os.urandom(256 * 1024))

    def test_a_store_opened_after_the_map_grew_still_grows_it(self):
        first = SmallMap(base_path=self.path, namespace=("test", "map"))
        self.fill(first, "a", 6)
        # A store made later, as another request makes it, starts from the default size again.
        second = SmallMap(base_path=self.path, namespace=("test", "map"))

        self.fill(second, "b", 6)

        self.assertEqual(len(second.get_value_sizes(Thing.THING)), 48)


class AfterFork(unittest.TestCase):
    def test_a_forked_worker_starts_without_the_parents_environments(self):
        path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, path, ignore_errors=True)
        store = DataStore(base_path=path, namespace=("test", "fork"))
        store.set(Thing.THING, "k", 1)
        self.assertTrue(DataStore._ENVS)

        DataStore.forget_envs_after_fork()

        self.assertFalse(DataStore._ENVS)
        self.assertEqual(DataStore(base_path=path, namespace=("test", "fork")).get(Thing.THING, "k"), 1)
        DataStore.close_all_envs()
