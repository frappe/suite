
# Temporary CI instrumentation.
import contextvars as _cv
import functools as _ft
import json as _json
import time as _time
from frappe.database.database import Database as _BaseDB
from frappe.database.sqlite import database as _sqlite
from frappe.database.sqlite.database import SQLiteDatabase as _SQLiteDB

_probe = _cv.ContextVar("ci_probe", default=None)

def _timed_db(fn, name):
    @_ft.wraps(fn)
    def wrapped(self, *args, **kwargs):
        sample = _probe.get()
        if sample is None:
            return fn(self, *args, **kwargs)
        started = _time.perf_counter_ns()
        try:
            return fn(self, *args, **kwargs)
        finally:
            elapsed = _time.perf_counter_ns() - started
            sample[name] = sample.get(name, 0) + elapsed
            if name == "sql":
                sample["queries"] = sample.get("queries", 0) + 1
                if args and str(args[0]).startswith("BEGIN IMMEDIATE"):
                    sample["writer"] = sample.get("writer", 0) + elapsed
    return wrapped

for _cls in [_BaseDB, _SQLiteDB]:
    _cls.execute_query = _timed_db(_cls.execute_query, "sql")
_BaseDB.connect = _timed_db(_BaseDB.connect, "connect")
_SQLiteDB.commit = _timed_db(_SQLiteDB.commit, "commit")

_rewrite_query = _sqlite._modify_query
def _profile_rewrite(query):
    sample = _probe.get()
    if sample is None:
        return _rewrite_query(query)
    started = _time.perf_counter_ns()
    try:
        return _rewrite_query(query)
    finally:
        sample["rewrite"] = sample.get("rewrite", 0) + _time.perf_counter_ns() - started
_sqlite._modify_query = _profile_rewrite

_wsgi = application
def application(environ, start_response):
    parts = environ.get("PATH_INFO", "").strip("/").split("/")
    route = "/".join(parts[:3]) if parts[:2] == ["api", "suite"] else (parts[0] or "/")
    sample = {}
    token = _probe.set(sample)
    started = _time.perf_counter_ns()
    cpu = _time.thread_time_ns()
    try:
        return _wsgi(environ, start_response)
    finally:
        sample["wall"] = _time.perf_counter_ns() - started
        sample["cpu"] = _time.thread_time_ns() - cpu
        sample["route"] = route
        sample["method"] = environ.get("REQUEST_METHOD", "")
        print("CI_SQL_PROFILE " + _json.dumps(sample), flush=True)
        _probe.reset(token)

import os as _os
import sqlite3 as _sqlite3
from frappe.database import database as _db_module
_SQLiteDB.create_connection = _timed_db(_SQLiteDB.create_connection, "open")
_SQLiteDB.get_connection = _timed_db(_SQLiteDB.get_connection, "get_connection")

_real_tz = _db_module.get_system_timezone
def _profile_timezone():
    sample = _probe.get()
    if sample is None:
        return _real_tz()
    started = _time.perf_counter_ns()
    try:
        return _real_tz()
    finally:
        sample["tz"] = sample.get("tz", 0) + _time.perf_counter_ns() - started
_db_module.get_system_timezone = _profile_timezone

class _ProfileCursor(_sqlite3.Cursor):
    def execute(self, sql, *args, **kwargs):
        sample = _probe.get()
        if sample is None or not sql.startswith("PRAGMA "):
            return super().execute(sql, *args, **kwargs)
        if sql == "PRAGMA journal_mode=WAL" and _os.environ.get("CI_SKIP_REPEAT_WAL") == "1":
            return self
        key = sql.split(' ', 1)[1].split('=', 1)[0].strip()
        started = _time.perf_counter_ns()
        try:
            return super().execute(sql, *args, **kwargs)
        finally:
            sample[key] = sample.get(key, 0) + _time.perf_counter_ns() - started

class _ProfileConnection(_sqlite3.Connection):
    def cursor(self, factory=_ProfileCursor):
        return super().cursor(factory)

_real_connect = _sqlite3.connect
def _profile_connect(*args, **kwargs):
    kwargs.setdefault("factory", _ProfileConnection)
    return _real_connect(*args, **kwargs)
_sqlite3.connect = _profile_connect
