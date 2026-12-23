import json
import os
import signal
import subprocess
import sys
import time
from collections.abc import Callable
from functools import partial
from threading import Barrier, Event, Thread
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.background_jobs import get_redis_conn
from rq.timeouts import JobTimeoutException, UnixSignalDeathPenalty

from suite.sheets.sync import places

HERE = "suite.sheets.sync.tests.test_places"
GAVE_UP = "Sheets calculation: gave up"
ran: list[str] = []
while_running: dict[str, Callable[[], object]] = {}


def calculate(sheet: str) -> None:
    ran.append(sheet)
    while_running.get(sheet, lambda: None)()


def calculate_values(sheet: str) -> None:
    ran.append(f"{sheet} values")


def die(sheet: str) -> None:
    os.kill(os.getpid(), signal.SIGKILL)


def own_keys():
    """Keep a test's calculations apart from other sites' tests: every site on a server shares its places."""
    return patch.object(places, "KEY_PREFIX", f"suite:sheets:calculation-test:{frappe.local.site}:")


def clear() -> None:
    ran.clear()
    while_running.clear()
    redis = get_redis_conn()
    for key in redis.scan_iter(f"{places.KEY_PREFIX}*"):
        redis.delete(key)


class TestPlaces(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        self.enterContext(own_keys())
        clear()
        self.addCleanup(clear)
        queued = patch.object(frappe, "enqueue")
        self.enqueue = queued.start()
        self.addCleanup(queued.stop)

    def ask(self, *sheets: str, method: str = "calculate") -> None:
        for sheet in sheets:
            places.request_calculation(f"{HERE}.{method}", sheet)

    def allow(self, count: int) -> None:
        allowed = patch.object(places, "PLACES", count)
        allowed.start()
        self.addCleanup(allowed.stop)

    def start_worker(self, before: Callable[[], object] = lambda: None) -> Thread:
        site = frappe.local.site

        def work() -> None:
            frappe.init(site)
            frappe.connect()
            before()
            places.run_oldest()
            frappe.destroy()

        worker = Thread(target=work)
        worker.start()
        self.addCleanup(worker.join)
        return worker

    def hold_until(self, started: Event, done: Event) -> None:
        started.set()
        done.wait(10)

    def hold(self, sheet: str) -> tuple[Event, Thread]:
        """Calculate `sheet` in another worker until the event is set."""
        started, done = Event(), Event()
        while_running[sheet] = partial(self.hold_until, started, done)
        self.ask(sheet)
        worker = self.start_worker()
        self.addCleanup(done.set)
        self.assertTrue(started.wait(10))
        return done, worker

    def given_up(self, sheet: str) -> list[str]:
        about_sheet = {"method": GAVE_UP, "error": ["like", f"%for sheet {sheet}:%"]}
        return frappe.get_all("Error Log", about_sheet, pluck="error")

    def test_only_one_of_two_racing_workers_gets_the_last_place(self):
        self.allow(1)
        for _ in range(20):
            clear()
            started, done = Event(), Event()
            hold = partial(self.hold_until, started, done)
            while_running.update({"a": hold, "b": hold})
            self.ask("a", "b")
            at_once = Barrier(2)
            workers = [self.start_worker(at_once.wait) for _ in range(2)]

            while all(worker.is_alive() for worker in workers):
                time.sleep(0.005)
            self.assertTrue(started.wait(10))
            self.assertEqual(len(ran), 1)

            done.set()
            for worker in workers:
                worker.join()
            places.run_oldest()
            self.assertEqual(sorted(ran), ["a", "b"])

    def test_a_finished_calculation_starts_the_next_one_waiting(self):
        self.ask("a", "b")
        self.enqueue.reset_mock()

        places.run_oldest()
        self.assertEqual((ran, self.enqueue.call_count), (["a"], 1))

        places.run_oldest()
        self.assertEqual((ran, self.enqueue.call_count), (["a", "b"], 1))

    def test_a_place_held_in_a_request_starts_what_waited_once_it_is_free(self):
        self.allow(1)
        with places.place_now() as has_place:
            self.ask("a")
            self.enqueue.reset_mock()
            places.run_oldest()
            with places.place_now() as has_another:
                self.assertEqual((has_place, has_another, ran), (True, False, []))

        self.assertEqual(self.enqueue.call_count, 1)

    def test_a_calculation_runs_in_the_request_while_a_place_is_free(self):
        self.allow(1)

        self.assertTrue(places.run_now(f"{HERE}.calculate", "a"))

        self.assertEqual(ran, ["a"])
        with places.place_now() as has_place:
            self.assertTrue(has_place)
        self.enqueue.assert_not_called()

    def test_a_calculation_is_not_run_in_the_request_while_its_sheet_runs_or_every_place_is_taken(self):
        self.allow(2)
        self.hold("a")

        self.assertFalse(places.run_now(f"{HERE}.calculate", "a"))
        with places.place_now():
            self.assertFalse(places.run_now(f"{HERE}.calculate", "b"))

        self.assertEqual(ran, ["a"])

    def test_a_calculation_run_in_the_request_is_not_run_again_by_the_job_that_waited_for_it(self):
        self.ask("a")

        self.assertTrue(places.run_now(f"{HERE}.calculate", "a"))
        places.run_oldest()

        self.assertEqual(ran, ["a"])

    def test_a_site_sets_how_many_run_at_once(self):
        self.hold("a")
        self.ask("b")
        with patch.dict(frappe.local.conf, {"sheets_calculation_places": 1}):
            places.run_oldest()
        self.assertEqual(ran, ["a"])

        with patch.dict(frappe.local.conf, {"sheets_calculation_places": 2}):
            places.run_oldest()
        self.assertEqual(ran, ["a", "b"])

    def test_sites_on_one_server_share_the_places(self):
        self.allow(1)
        self.hold("a")
        with patch.object(frappe.local, "site", "other.localhost"):
            self.ask("b")
            places.run_oldest()

        self.assertEqual(ran, ["a"])

    def test_a_calculation_sees_an_edit_saved_after_its_job_began(self):
        key = frappe.generate_hash()
        saved = {"parent": "__default", "defkey": key}
        seen: list[str | None] = []
        while_running["a"] = lambda: seen.append(frappe.db.get_value("DefaultValue", saved, "defvalue"))
        self.addCleanup(frappe.db.commit)
        self.addCleanup(frappe.db.delete, "DefaultValue", saved)
        self.ask("a")
        job_began, edited = Event(), Event()
        self.addCleanup(edited.set)

        def begin() -> None:
            frappe.db.begin()
            frappe.db.get_value("DefaultValue", saved, "defvalue")
            job_began.set()
            edited.wait(10)

        worker = self.start_worker(begin)
        self.assertTrue(job_began.wait(10))
        frappe.db.set_default(key, "edited")
        frappe.db.commit()
        edited.set()
        worker.join()

        self.assertEqual(seen, ["edited"])

    def test_a_sheet_asked_for_twice_runs_once_at_a_time(self):
        self.allow(3)
        done, worker = self.hold("a")
        self.ask("a", "a")
        self.ask("a", method="calculate_values")
        places.run_oldest()
        self.assertEqual(ran, ["a"])

        done.set()
        worker.join()
        for _ in range(3):
            places.run_oldest()
        self.assertEqual(ran, ["a", "a", "a values"])

    def run_queued(self) -> None:
        """Run the job queued last, as a worker would."""
        job = self.enqueue.call_args
        job.args[0](queued=job.kwargs.get("queued"))

    def test_a_sheet_has_at_most_one_job_waiting_for_it(self):
        self.allow(1)
        self.ask("a", "a", "a")
        self.assertEqual(self.enqueue.call_count, 1)
        self.run_queued()
        self.ask("a")
        self.assertEqual(self.enqueue.call_count, 2, "its job began")
        self.run_queued()

        done, worker = self.hold("b")
        jobs = self.enqueue.call_count
        self.ask("b", "c", "c")
        self.assertEqual(self.enqueue.call_count, jobs + 1, "c's request queues one job")
        self.run_queued()
        self.ask("c", "c")
        self.assertEqual(self.enqueue.call_count, jobs + 2, "c's job found no place")

        done.set()
        worker.join()
        self.assertEqual(ran, ["a", "a", "b"])

    def test_a_killed_worker_frees_its_place_and_its_calculation_runs_again(self):
        self.allow(1)
        self.ask("a", method="die")
        script = f"""
import frappe
from suite.sheets.sync import places
places.KEY_PREFIX = {places.KEY_PREFIX!r}
frappe.init({frappe.local.site!r}, sites_path={os.path.abspath(frappe.local.sites_path)!r})
frappe.connect()
places.LEASE_SECONDS = 2
places.run_oldest()
"""
        killed = subprocess.run([sys.executable, "-c", script], cwd=frappe.local.sites_path, check=False)
        self.assertEqual(killed.returncode, -signal.SIGKILL)

        self.ask("b")
        places.run_oldest()
        self.assertEqual(ran, [])

        time.sleep(2.1)
        places.queue_waiting()
        places.run_oldest()
        self.assertEqual(ran, ["b"])
        with patch(f"{HERE}.die", calculate):
            places.run_oldest()
        self.assertEqual(ran, ["b", "a"])

    def test_a_killed_worker_frees_its_place_and_its_sheet_within_a_minute(self):
        self.ask("a", method="die")
        script = f"""
import frappe
from suite.sheets.sync import places
places.KEY_PREFIX = {places.KEY_PREFIX!r}
frappe.init({frappe.local.site!r}, sites_path={os.path.abspath(frappe.local.sites_path)!r})
frappe.connect()
places.run_oldest()
"""
        killed = subprocess.run([sys.executable, "-c", script], cwd=frappe.local.sites_path, check=False)
        self.assertEqual(killed.returncode, -signal.SIGKILL)

        redis = get_redis_conn()
        sheet = places.sheet_key(json.dumps([f"{HERE}.die", "a"]))
        [place] = [key for key in redis.scan_iter(f"{places.KEY_PREFIX}place:*") if redis.ttl(key) > 0]
        self.assertTrue(all(0 < redis.ttl(key) <= 60 for key in (place, sheet)), "both free within a minute")

    def test_a_calculation_running_past_its_lease_keeps_its_place_and_runs_once(self):
        self.allow(1)
        with patch.object(places, "LEASE_SECONDS", 2), patch.object(places, "RENEW_SECONDS", 0.2):
            done, worker = self.hold("a")
            time.sleep(2.5)
            self.ask("a", "b")
            places.queue_waiting()
            places.run_oldest()
            self.assertEqual(ran, ["a"])

            done.set()
            worker.join()

        self.assertEqual(
            get_redis_conn().hlen(places.site_key("runs")), 0, "no run of it was counted as lost"
        )

    def test_a_calculation_past_its_time_limit_is_stopped_and_frees_its_place(self):
        self.allow(1)
        while_running["a"] = lambda: time.sleep(10)
        self.ask("a", "b")
        queued = self.enqueue.call_args
        with self.assertRaises(JobTimeoutException), UnixSignalDeathPenalty(1, JobTimeoutException):
            queued.args[0]()

        places.run_oldest()
        self.assertEqual(ran, ["a", "b"])

    def test_a_late_worker_frees_nothing_the_next_one_holds(self):
        self.allow(1)
        with patch.object(places, "LEASE_SECONDS", 1):
            late_done, late_worker = self.hold("a")
        time.sleep(1.1)
        self.hold("a")

        late_done.set()
        late_worker.join()
        self.ask("a", "b")
        places.run_oldest()
        self.assertEqual(ran, ["a", "a"])

    def test_a_calculation_that_never_gets_a_place_is_given_up_and_logged(self):
        self.allow(1)
        sheet = frappe.generate_hash()
        self.hold("a")
        self.ask(sheet)
        for _ in range(places.MAX_WAITS - 1):
            places.queue_waiting()
        self.assertEqual(self.given_up(sheet), [])

        places.queue_waiting()
        [reason] = self.given_up(sheet)
        self.assertIn("no place became free", reason)
        self.enqueue.reset_mock()
        places.queue_waiting()
        self.enqueue.assert_not_called()

    def test_a_calculation_that_keeps_failing_is_given_up_and_logged(self):
        sheet = frappe.generate_hash()
        while_running[sheet] = lambda: 1 / 0
        self.ask(sheet)
        for _ in range(places.MAX_RUNS + 1):
            try:
                places.run_oldest()
            except ZeroDivisionError:
                frappe.db.rollback()
            places.queue_waiting()

        self.assertEqual(ran, [sheet] * places.MAX_RUNS)
        [reason] = self.given_up(sheet)
        self.assertIn("it failed", reason)
