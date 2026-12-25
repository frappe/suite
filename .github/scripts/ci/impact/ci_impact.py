"""Record which of Suite's files each test runs, for the impact map. record.sh loads it into every Python process of a bench.

Each process appends "<test>\t<file>" lines to a file of its own in $IMPACT_DIR. The test is the one that
$IMPACT_DIR/current names, or in a process that runs unit tests, the test module.
"""

import os
import sys
import threading
import time

DIRECTORY = os.environ.get("IMPACT_DIR")
ROOT = os.environ.get("IMPACT_ROOT", "").rstrip("/") + "/"
PERIOD = 0.02

current = ""
seen: set[tuple[str, str]] = set()
log = None
tool = None


def note(path: str) -> None:
    global log
    if not current or not path.startswith(ROOT) or "/node_modules/" in path or "/__pycache__/" in path:
        return
    key = (current, path)
    if key in seen:
        return
    seen.add(key)
    if log is None:
        log = os.open(f"{DIRECTORY}/py-{os.getpid()}.tsv", os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o666)
    os.write(log, f"{current}\t{path[len(ROOT) :]}\n".encode())


def started(code, _offset):
    if code.co_name != "<module>":
        note(code.co_filename)
    return sys.monitoring.DISABLE


def audited(event, args):
    if event == "open" and isinstance(args[0], str) and not args[0].endswith((".py", ".pyc")):
        if args[0].startswith("/"):
            note(os.path.normpath(args[0]))
    elif event == "subprocess.Popen" and not isinstance(args[1], str | bytes):
        for argument in args[1] or ():
            if isinstance(argument, str) and argument.startswith("/"):
                note(argument)


def switch(test: str) -> None:
    global current
    if test != current:
        current = test
        sys.monitoring.restart_events()


def follow() -> None:
    path = f"{DIRECTORY}/current"
    while True:
        try:
            with open(path, encoding="utf-8") as file:
                switch(file.read())
        except OSError:
            pass
        time.sleep(PERIOD)


def forked() -> None:
    global log
    log = None
    seen.clear()
    begin()


def begin() -> None:
    threading.Thread(target=follow, daemon=True, name="ci-impact").start()


def follow_unittest() -> None:
    import unittest

    run, setup = unittest.TestCase.run, unittest.TestSuite._handleClassSetUp

    def run_and_note(self, result=None):
        switch(type(self).__module__)
        return run(self, result)

    def setup_and_note(self, test, result):
        switch(type(test).__module__)
        return setup(self, test, result)

    unittest.TestCase.run = run_and_note
    unittest.TestSuite._handleClassSetUp = setup_and_note


if DIRECTORY and len(ROOT) > 1:
    tool = sys.monitoring.PROFILER_ID
    sys.monitoring.use_tool_id(tool, "ci-impact")
    sys.monitoring.register_callback(tool, sys.monitoring.events.PY_START, started)
    sys.monitoring.set_events(tool, sys.monitoring.events.PY_START)
    sys.addaudithook(audited)
    if os.environ.get("IMPACT_UNITTEST"):
        current = "*"
        follow_unittest()
    else:
        os.register_at_fork(after_in_child=forked)
        begin()
