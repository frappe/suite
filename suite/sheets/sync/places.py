"""Places for background calculations: a fixed number run at once on a server, whichever site they are for.

A calculation waits in a list in Redis until a worker takes a place for it, so no worker waits. Its place and its
sheet are keys that expire, under a token, so a dead worker's place frees itself and a late worker can't free the
next one's. A running calculation renews them, so they expire soon after its worker dies but never while it runs.
`queue_waiting` puts a calculation that started but didn't finish back in the list.
"""

import json
import secrets
import time
from collections.abc import Iterator
from contextlib import contextmanager
from threading import Event, Thread

import frappe
from frappe.utils import cint
from frappe.utils.background_jobs import get_redis_conn
from redis import Redis
from redis.exceptions import RedisError

from suite.content.admission import RELEASE_SCRIPT

PLACES = 2
TIMEOUT = 300
LEASE_SECONDS = 60
RENEW_SECONDS = 20
QUEUED_SECONDS = TIMEOUT + 90
GAVE_UP_SECONDS = 24 * 60 * 60
MAX_WAITS = 15
MAX_RUNS = 3
WAIT_STEP_S = 0.25
KEY_PREFIX = "suite:sheets:calculation:"
RENEW_SCRIPT = (
    "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('expire', KEYS[1], ARGV[2]) end return 0"
)


def request_calculation(method: str, sheet: str) -> None:
    """Run `method(sheet)` in the background once a place is free, as Administrator.

    `method` is a dotted path. Ask after committing what it has to read. Asking again before it starts changes
    nothing, and asking while it runs runs it once more afterwards. It is stopped after `TIMEOUT` seconds and tried
    again when it doesn't finish, so it must be safe to repeat. A job is queued only when the sheet isn't running
    and no job queued for this calculation has begun, so each poll of a waiting sheet queues at most one job.
    """
    redis = get_redis_conn()
    calculation = json.dumps([method, sheet])
    redis.zadd(site_key("waiting"), {calculation: time.time()}, nx=True)
    if redis.exists(sheet_key(calculation)):
        return

    if redis.set(queued_key(calculation), 1, nx=True, ex=QUEUED_SECONDS):
        queue_worker(calculation)


def run_oldest(queued: str | None = None) -> None:
    """Run the calculation that has waited longest, as its queued job, or end at once when every place is taken.

    `queued` is the calculation whose request queued this job: once it begins, asking for that one queues again.
    """
    redis = get_redis_conn()
    if queued is not None:
        redis.delete(queued_key(queued))
    token = secrets.token_hex(16)
    place = take_place(redis, token)
    if place is None:
        return

    calculation = None
    try:
        calculation = start_oldest(redis, token)
        if calculation is not None:
            with renewed(redis, token, place, sheet_key(calculation)):
                run(redis, token, calculation)
    finally:
        redis.eval(RELEASE_SCRIPT, 1, place, token)
        if calculation is not None and redis.zcard(site_key("waiting")):
            queue_worker()


def queue_waiting() -> None:
    """Every few minutes: try again what still waits for a place and what started but didn't finish.

    After `MAX_WAITS` of these or `MAX_RUNS` unfinished runs it gives the calculation up and logs why. A calculation
    leaves a list only once it is in the next one or its end is logged, so a worker killed here loses none.
    """
    redis = get_redis_conn()
    for calculation in redis.zrange(site_key("waiting"), 0, -1):
        if redis.hincrby(site_key("waits"), calculation, 1) >= MAX_WAITS:
            give_up(redis, calculation, "no place became free in time")
            redis.zrem(site_key("waiting"), calculation)

    for token, calculation in redis.hgetall(site_key("started")).items():
        if redis.get(sheet_key(calculation)) == token or not redis.hexists(site_key("started"), token):
            continue

        if redis.hincrby(site_key("runs"), calculation, 1) < MAX_RUNS:
            redis.zadd(site_key("waiting"), {calculation: time.time()}, nx=True)
        else:
            give_up(redis, calculation, "it failed, ran too long or lost its worker each time it ran")

        redis.hdel(site_key("started"), token)

    for _ in range(min(places(), redis.zcard(site_key("waiting")))):
        queue_worker()


def knows(method: str, sheet: str) -> bool:
    """Whether `method(sheet)` waits, runs, is listed as started, or was given up in the last `GAVE_UP_SECONDS`."""
    redis = get_redis_conn()
    calculation = json.dumps([method, sheet])
    return (
        redis.zscore(site_key("waiting"), calculation) is not None
        or bool(redis.exists(sheet_key(calculation), gave_up_key(calculation)))
        or calculation.encode() in redis.hvals(site_key("started"))
    )


def places() -> int:
    """Read how many calculations may run at once: the site's `sheets_calculation_places`, or `PLACES`."""
    return max(1, cint(frappe.conf.get("sheets_calculation_places", PLACES)))


def take_place(redis: Redis, token: str) -> str | None:
    """Take a free place under `token` and answer its key, or None when all are taken."""
    for index in range(places()):
        place = f"{KEY_PREFIX}place:{index}"
        if redis.set(place, token, nx=True, ex=LEASE_SECONDS):
            return place

    return None


@contextmanager
def place_now(wait_s: float = 0) -> Iterator[bool]:
    """Hold a place while the caller calculates in its own request; False when all stay taken for `wait_s`."""
    redis = get_redis_conn()
    token = secrets.token_hex(16)
    place = take_place(redis, token)
    gives_up_at = time.monotonic() + wait_s
    while place is None and time.monotonic() < gives_up_at:
        time.sleep(WAIT_STEP_S)
        place = take_place(redis, token)

    try:
        if place is None:
            yield False
        else:
            with renewed(redis, token, place):
                yield True
    finally:
        if place is not None:
            redis.eval(RELEASE_SCRIPT, 1, place, token)
            if redis.zcard(site_key("waiting")):
                queue_worker()


def run_now(method: str, sheet: str, **options: object) -> bool:
    """Run and commit `method(sheet, **options)` in the caller's request, as its user, when a place is free; False when
    every place is taken or the sheet's calculation runs already, so the caller asks for it with `request_calculation`.

    A job that waited for the same calculation finds nothing left to run.
    """
    redis = get_redis_conn()
    calculation = json.dumps([method, sheet])
    token = secrets.token_hex(16)
    place = take_place(redis, token)
    if place is None:
        return False

    key = sheet_key(calculation)
    try:
        if not redis.set(key, token, nx=True, ex=LEASE_SECONDS):
            return False

        try:
            with renewed(redis, token, place, key):
                frappe.get_attr(method)(sheet, **options)
                frappe.db.commit()
            redis.zrem(site_key("waiting"), calculation)
            forget_tries(redis, calculation)
        finally:
            redis.eval(RELEASE_SCRIPT, 1, key, token)
        return True
    finally:
        redis.eval(RELEASE_SCRIPT, 1, place, token)
        if redis.zcard(site_key("waiting")):
            queue_worker()


@contextmanager
def renewed(redis: Redis, token: str, *keys: str) -> Iterator[None]:
    """Keep `keys` from expiring while the block runs, where `token` still holds them, every `RENEW_SECONDS`."""
    stop = Event()
    every, lease = RENEW_SECONDS, LEASE_SECONDS

    def renew() -> None:
        while not stop.wait(every):
            for key in keys:
                try:
                    redis.eval(RENEW_SCRIPT, 1, key, token, lease)
                except RedisError:
                    pass

    renewer = Thread(target=renew, daemon=True)
    renewer.start()
    try:
        yield
    finally:
        stop.set()
        renewer.join()


def start_oldest(redis: Redis, token: str) -> bytes | None:
    """Take the oldest waiting calculation whose sheet isn't in a place already, or None without one."""
    for calculation in redis.zrange(site_key("waiting"), 0, -1):
        if not redis.set(sheet_key(calculation), token, nx=True, ex=LEASE_SECONDS):
            continue

        redis.hset(site_key("started"), token, calculation)
        if redis.zrem(site_key("waiting"), calculation):
            return calculation

        redis.hdel(site_key("started"), token)
        redis.eval(RELEASE_SCRIPT, 1, sheet_key(calculation), token)

    return None


def run(redis: Redis, token: str, calculation: bytes) -> None:
    """Run and commit a started calculation; one that doesn't finish stays listed as started for `queue_waiting`.

    It reads in a new transaction: the job's own may have begun before an edit whose request joined this one.
    """
    method, sheet = json.loads(calculation)
    frappe.set_user("Administrator")
    try:
        frappe.db.rollback()
        frappe.get_attr(method)(sheet)
        frappe.db.commit()
        redis.hdel(site_key("started"), token)
        forget_tries(redis, calculation)
    finally:
        redis.eval(RELEASE_SCRIPT, 1, sheet_key(calculation), token)


def give_up(redis: Redis, calculation: bytes, reason: str) -> None:
    """Log why a calculation won't be tried again until someone asks for it."""
    method, sheet = json.loads(calculation)
    frappe.log_error(title="Sheets calculation: gave up", message=f"{method} for sheet {sheet}: {reason}")
    frappe.db.commit()
    redis.set(gave_up_key(calculation), 1, ex=GAVE_UP_SECONDS)
    forget_tries(redis, calculation)


def forget_tries(redis: Redis, calculation: bytes) -> None:
    """Start a calculation's counts again."""
    redis.hdel(site_key("waits"), calculation)
    redis.hdel(site_key("runs"), calculation)


def queue_worker(queued: str | None = None) -> None:
    """Queue a job that runs the oldest waiting calculation; `queued` names the request that asked for it."""
    frappe.enqueue(run_oldest, queue="long", timeout=TIMEOUT, queued=queued)


def site_key(name: str) -> str:
    """Name one of the site's own keys."""
    return f"{KEY_PREFIX}{frappe.local.site}:{name}"


def sheet_key(calculation: bytes | str) -> str:
    """Name the key that a sheet's running calculation holds."""
    _, sheet = json.loads(calculation)
    return site_key(f"sheet:{sheet}")


def queued_key(calculation: bytes | str) -> str:
    """Name the key that says a job was queued for a waiting calculation that hasn't started yet."""
    method, sheet = json.loads(calculation)
    return site_key(f"queued:{method}:{sheet}")


def gave_up_key(calculation: bytes | str) -> str:
    """Name the key that says a calculation was given up lately."""
    method, sheet = json.loads(calculation)
    return site_key(f"gave_up:{method}:{sheet}")
