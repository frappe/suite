# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Vandelay, the program an import runs: fetched as pinned, run with the password out of sight,
and followed by what it logs. A stand-in program answers in its place."""

import base64
import contextlib
import hashlib
import http.server
import io
import os
import shutil
import socket
import socketserver
import subprocess
import tarfile
import tempfile
import threading
import time
from unittest import mock
from urllib.parse import urlsplit

import frappe
import requests
from frappe.tests import UnitTestCase

from suite.mail import account_import
from suite.mail.account_import import archives, disk, egress, oauth, sources, vandelay

PROGRAM = b"#!/bin/sh\nexit 0\n"
STAND_IN = """#!/bin/sh
printf '%s\\n' "$@" > "$0.command"
printf '%s\\n' "$VANDELAY_PASSWORD" > "$0.password"
printf '%s\\n' "$VANDELAY_TOKEN" > "$0.token"
env | grep -i '_proxy=' | sort > "$0.proxies"
cat "$0.logged" >&2
cat "$0.printed"
{then}
"""
READ_LOG = """IMAP UID SEARCH ALL -> OK UID SEARCH completed. (15 ms)
Folder "INBOX": 1,004 new, 0 vanished, 0 present
IMAP UID FETCH 1:* (UID) -> OK UID FETCH completed. (2 ms)
IMAP UID FETCH 101:356,400 (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[]) -> OK UID FETCH completed. (103 ms)
IMAP UID FETCH 500:509 (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[]) -> NO UID FETCH failed. (9 ms)
warning: one message was answered without its content
"""
WRITE_LOG = """Exporting emails
JMAP POST https://mail.example.test/jmap/ -> 200 (6 ms)
JMAP POST https://mail.example.test/jmap/upload/a1/ -> 200 (4 ms)
JMAP POST https://mail.example.test/jmap/upload/a1/ -> 429 (4 ms)
JMAP POST https://mail.example.test/jmap/upload/a1/ -> 200 (5 ms)
"""
ACCOUNT_LOG = """Importing emails
JMAP POST https://mail.example.test/jmap/ -> 200 (6 ms)
JMAP GET https://mail.example.test/jmap/download/a1/b1/email -> 200 (4 ms)
JMAP GET https://mail.example.test/jmap/download/a1/b2/email -> 404 (4 ms)
JMAP GET https://mail.example.test/jmap/download/a1/b3/email -> 200 (5 ms)
"""
EXPORTED = """
Exported from /srv/archive.sqlite

  Type       Created  Matched  Updated  Destroyed  Failed
  Mailboxes        2        5        0          0       0
  Emails       1,204        3        0          0       0
  Total        1,206        8        0          0       0
"""


class TestVandelayInstall(UnitTestCase):
    BUILD = "vandelay-test-build"

    def setUp(self) -> None:
        self.directory = tempfile.mkdtemp(prefix="vandelay-install-test-")
        self.addCleanup(shutil.rmtree, self.directory, ignore_errors=True)
        release = io.BytesIO()
        with tarfile.open(fileobj=release, mode="w:gz") as archive:
            member = tarfile.TarInfo(f"{self.BUILD}/vandelay")
            member.size = len(PROGRAM)
            archive.addfile(member, io.BytesIO(PROGRAM))
        self.release = release.getvalue()
        machine = (vandelay.platform.system(), vandelay.platform.machine())
        self.builds = {machine: (self.BUILD, hashlib.sha256(self.release).hexdigest())}
        self.get = self.patch(vandelay.requests, "get", return_value=mock.Mock(content=self.release))
        self.patch(vandelay, "get_directory", return_value=self.directory)

    def patch(self, owner: object, name: str, **kwargs) -> mock.Mock:
        patcher = mock.patch.object(owner, name, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def test_a_missing_vandelay_is_fetched_once_and_replaces_an_older_release(self) -> None:
        self.patch(vandelay, "BUILDS", new=self.builds)
        older = os.path.join(self.directory, "vandelay-1.0.0")
        with open(older, "w") as file:
            file.write("older")

        binary = vandelay.get_binary()
        vandelay.get_binary()

        with open(binary, "rb") as file:
            self.assertEqual(file.read(), PROGRAM)
        self.assertTrue(os.access(binary, os.X_OK))
        self.assertEqual(os.listdir(self.directory), [f"vandelay-{vandelay.VERSION}"])
        self.assertEqual(self.get.call_count, 1)
        self.assertIn(f"/v{vandelay.VERSION}/{self.BUILD}.tar.gz", self.get.call_args.args[0])

    def test_a_download_that_is_not_the_pinned_release_is_never_kept(self) -> None:
        tampered = {machine: (build, "0" * 64) for machine, (build, _checksum) in self.builds.items()}
        self.patch(vandelay, "BUILDS", new=tampered)

        with self.assertRaises(vandelay.ChecksumMismatchError):
            vandelay.get_binary()
        self.assertEqual(os.listdir(self.directory), [])

    def test_install_carries_on_whatever_stops_the_fetch(self) -> None:
        self.patch(vandelay, "BUILDS", new=self.builds)
        tampered = {machine: (build, "0" * 64) for machine, (build, _checksum) in self.builds.items()}
        for what, owner, name, broken in (
            ("offline", vandelay.requests, "get", {"side_effect": requests.ConnectionError("offline")}),
            ("not the pinned release", vandelay, "BUILDS", {"new": tampered}),
            ("unwritable", vandelay.os, "makedirs", {"side_effect": PermissionError("read-only")}),
        ):
            with (
                self.subTest(what=what),
                mock.patch.object(owner, name, **broken),
                mock.patch.object(frappe, "log_error") as logged,
            ):
                account_import.fetch_tool()
                logged.assert_called_once()
                self.assertEqual(os.listdir(self.directory), [])


class TestVandelay(UnitTestCase):
    def test_counts_are_read_from_the_table_vandelay_prints(self) -> None:
        counts = vandelay.parse_counts(EXPORTED)
        self.assertEqual(
            counts["Emails"], {"Created": 1204, "Matched": 3, "Updated": 0, "Destroyed": 0, "Failed": 0}
        )
        self.assertEqual(counts["Mailboxes"]["Created"], 2)

    def test_the_password_travels_in_the_environment_not_the_command(self) -> None:
        program = self.stand_in(printed=EXPORTED)
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)

        vandelay.read(source, "app-password", "/srv/archive.sqlite", threads=4, timeout=60)

        with open(f"{program}.command") as file:
            command = file.read().splitlines()
        self.assertEqual(
            command[:4],
            ["import", "imap", "--url=imaps://imap.example.com:993", "--auth-basic=me@example.com"],
        )
        self.assertEqual(command[-1], "/srv/archive.sqlite")
        self.assertNotIn("app-password", command)
        with open(f"{program}.password") as file:
            self.assertEqual(file.read().strip(), "app-password")

        signed_in = sources.Source("IMAP", "me@example.com", "imap.example.com", 993, authentication="OAuth")
        vandelay.count(signed_in, "an-access-token", "/srv/archive.sqlite", threads=4, timeout=60)

        with open(f"{program}.command") as file:
            command = file.read().splitlines()
        self.assertEqual(command[3:6], ["--auth-bearer", "--auth-user=me@example.com", "--dry-run"])
        self.assertNotIn("an-access-token", command)
        with open(f"{program}.token") as token, open(f"{program}.password") as password:
            self.assertEqual((token.read().strip(), password.read().strip()), ("an-access-token", ""))

    def test_an_extracted_upload_is_read_from_its_folder_with_no_sign_in(self) -> None:
        for kind in ("Maildir", "Takeout"):
            with self.subTest(kind=kind):
                program = self.stand_in(printed=EXPORTED)
                vandelay.read(
                    sources.Source(kind, path="/srv/files"), "", "/srv/archive.sqlite", threads=6, timeout=60
                )

                with open(f"{program}.command") as file:
                    command = file.read().splitlines()
                self.assertEqual(command[:3], ["import", kind.lower(), "/srv/files"])
                self.assertEqual(command[-1], "/srv/archive.sqlite")
                self.assertIn("--threads=6", command)
                self.assertFalse([argument for argument in command if argument.startswith("--auth")])

    def test_only_the_items_a_source_brings_are_written_as_many_at_once_as_asked(self) -> None:
        program = self.stand_in(printed=EXPORTED)
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)
        takeout = sources.Source("Takeout", path="/srv/files")

        vandelay.write(
            target, "app-password", "/srv/archive.sqlite", objects=takeout.objects, threads=12, timeout=60
        )

        with open(f"{program}.command") as file:
            command = file.read().splitlines()
        self.assertIn("--objects=mailbox,email,calendar,calendarevent,addressbook,contactcard", command)
        self.assertIn("--threads=12", command)

    def test_an_account_is_read_over_jmap_and_followed_by_the_messages_it_downloads(self) -> None:
        program = self.stand_in(printed=EXPORTED, logged=ACCOUNT_LOG)
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", False)
        heard: list[int] = []

        vandelay.read_account(
            target,
            "app-password",
            "/srv/archive.sqlite",
            objects="addressbook,contactcard",
            threads=3,
            timeout=60,
            watch=heard.append,
        )

        with open(f"{program}.command") as file:
            command = file.read().splitlines()
        self.assertEqual(command[:2], ["import", "jmap"])
        for argument in (
            "--url=https://mail.example.test",
            "--auth-basic=me@example.test",
            "--account-id=a1",
            "--objects=addressbook,contactcard",
            "--allow-invalid-certs",
            "--threads=3",
        ):
            self.assertIn(argument, command)
        self.assertEqual(command[-1], "/srv/archive.sqlite")
        self.assertEqual(heard, [2])

    def test_a_run_that_prints_no_counts_is_not_taken_for_a_success(self) -> None:
        self.stand_in(printed="")
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)

        with self.assertRaises(vandelay.SummaryMissingError):
            vandelay.write(
                target, "app-password", "/srv/archive.sqlite", objects="mailbox,email", threads=4, timeout=60
            )

    def test_a_step_is_followed_by_the_messages_its_log_reports_done(self) -> None:
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)
        heard = {"read": [], "written": []}

        self.stand_in(printed=EXPORTED, logged=READ_LOG)
        read = vandelay.read(
            source, "app-password", "/srv/archive.sqlite", threads=4, timeout=60, watch=heard["read"].append
        )
        self.stand_in(printed=EXPORTED, logged=WRITE_LOG)
        vandelay.write(
            target,
            "app-password",
            "/srv/archive.sqlite",
            objects="mailbox,email",
            threads=4,
            timeout=60,
            watch=heard["written"].append,
        )

        self.assertEqual(heard, {"read": [257], "written": [2]})
        self.assertIn('Folder "INBOX": 1,004 new', read.output)
        self.assertIn("warning: one message was answered without its content", read.output)
        self.assertNotIn("UID FETCH", read.output)

    def test_a_step_that_outlasts_its_time_is_stopped(self) -> None:
        self.stand_in(printed=EXPORTED, then="exec sleep 30")
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)

        with self.assertRaises(subprocess.TimeoutExpired):
            vandelay.read(source, "app-password", "/srv/archive.sqlite", threads=4, timeout=0.2)

    def test_a_step_that_logs_nothing_is_still_watched_and_stopped_when_told(self) -> None:
        self.stand_in(printed=EXPORTED, then="exec sleep 30")
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        watch = mock.Mock(side_effect=[None, InterruptedError])
        watching = mock.patch.object(vandelay, "WATCH_EVERY", 0.05)
        watching.start()
        self.addCleanup(watching.stop)

        with self.assertRaises(InterruptedError):
            vandelay.count(source, "app-password", "/srv/archive.sqlite", threads=4, timeout=2, watch=watch)
        self.assertEqual(watch.call_args_list, [mock.call(0), mock.call(0)])

    def test_a_step_is_stopped_once_the_disk_holding_its_archive_fills(self) -> None:
        self.stand_in(printed=EXPORTED, then="exec sleep 30")
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        archive = os.path.join(tempfile.mkdtemp(prefix="vandelay-archive-"), "archive.sqlite")
        self.addCleanup(shutil.rmtree, os.path.dirname(archive), ignore_errors=True)
        full = mock.Mock(free=disk.FREE_DISK_MARGIN - 1)
        watching = mock.patch.object(vandelay, "WATCH_EVERY", 0.05)
        watching.start()
        self.addCleanup(watching.stop)

        with (
            mock.patch.object(disk.shutil, "disk_usage", return_value=full),
            self.assertRaises(disk.NoRoomError),
        ):
            vandelay.read(source, "app-password", archive, threads=4, timeout=2)

    def test_a_log_line_that_cannot_be_counted_or_read_is_passed_over(self) -> None:
        logged = (
            b"IMAP UID FETCH 1:3 (UID BODY.PEEK[]) -> OK UID FETCH completed. (3 ms)\n"
            b"IMAP UID FETCH 4:* (UID BODY.PEEK[]) -> OK UID FETCH completed. (3 ms)\n"
            b"warning: a folder named \xff\xfe could not be read\n"
            b"IMAP UID FETCH 9,12:13 (UID BODY.PEEK[]) -> OK UID FETCH completed. (3 ms)\n"
        )
        self.stand_in(printed=EXPORTED, logged=logged)
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        heard = []

        read = vandelay.read(
            source, "app-password", "/srv/archive.sqlite", threads=4, timeout=10, watch=heard.append
        )

        self.assertEqual((read.status, heard), (0, [6]))
        self.assertIn("a folder named \ufffd\ufffd could not be read", read.output)

    def test_only_a_calendar_or_contacts_read_goes_through_the_proxy(self) -> None:
        program = self.stand_in(printed=EXPORTED)
        dav = sources.Source("CalDAV", "me@example.com", url="https://dav.example.com/")
        imap = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)
        steps = {
            "dav": lambda: vandelay.read(dav, "app-password", "/srv/archive.sqlite", threads=4, timeout=60),
            "imap": lambda: vandelay.read(imap, "app-password", "/srv/archive.sqlite", threads=4, timeout=60),
            "write": lambda: vandelay.write(
                target, "app-password", "/srv/archive.sqlite", objects="mailbox,email", threads=4, timeout=60
            ),
        }
        heard = {}
        with mock.patch.dict(os.environ, {"NO_PROXY": "*", "https_proxy": "http://site-proxy:3128"}):
            for step, run in steps.items():
                run()
                with open(f"{program}.proxies") as file:
                    heard[step] = dict(line.split("=", 1) for line in file.read().splitlines())

        self.assertEqual(set(heard["dav"]), {"ALL_PROXY", "HTTPS_PROXY", "HTTP_PROXY"})
        self.assertRegex(heard["dav"]["ALL_PROXY"], r"^http://[\w-]+@127\.0\.0\.1:\d+$")
        expected = {"NO_PROXY": "*", "https_proxy": "http://site-proxy:3128"}
        self.assertEqual((heard["imap"], heard["write"]), (expected, expected))

    def stand_in(self, *, printed: str, logged: str | bytes = "", then: str = "exit 0") -> str:
        """A program in Vandelay's place: it notes how it was run, then logs and prints as told."""

        directory = tempfile.mkdtemp(prefix="vandelay-stand-in-")
        self.addCleanup(shutil.rmtree, directory, ignore_errors=True)
        program = os.path.join(directory, "vandelay")
        for suffix, text in ((".printed", printed), (".logged", logged)):
            with open(program + suffix, "wb") as file:
                file.write(text if isinstance(text, bytes) else text.encode())
        with open(program, "w") as file:
            file.write(STAND_IN.format(then=then))
        os.chmod(program, 0o755)
        patcher = mock.patch.object(vandelay, "get_binary", return_value=program)
        patcher.start()
        self.addCleanup(patcher.stop)
        return program


class Listener(http.server.ThreadingHTTPServer):
    """An HTTP server on ``host`` that notes each request it gets and answers it as ``answer`` says."""

    def __init__(self, host: str, answer: tuple[int, dict[str, str]]) -> None:
        self.heard: list[tuple[str, str]] = []
        listener = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def answer(self) -> None:
                listener.heard.append((self.command, self.path))
                self.send_response(answer[0])
                for name, value in {**answer[1], "Content-Length": "0"}.items():
                    self.send_header(name, value)
                self.end_headers()

            do_GET = do_PROPFIND = do_REPORT = do_OPTIONS = answer

            def log_message(self, *_arguments: object) -> None:
                pass

        super().__init__((host, 0), Handler)
        threading.Thread(target=self.serve_forever, daemon=True).start()

    @property
    def address(self) -> str:
        return f"{self.server_address[0]}:{self.server_address[1]}"


class ImapListener(socketserver.ThreadingTCPServer):
    """An IMAP server on the loopback address that answers every sign-in with ``answer``, having
    said it takes the ``mechanism`` of sign-in. With ``challenge`` it first answers a sign-in with
    that, as a server does that says why it refuses a token, and waits for the reply."""

    daemon_threads = True

    def __init__(self, answer: bytes, mechanism: bytes = b"PLAIN", challenge: bytes = b"") -> None:
        capability = b"CAPABILITY IMAP4rev1 AUTH=" + mechanism

        class Handler(socketserver.StreamRequestHandler):
            def handle(self) -> None:
                self.wfile.write(b"* OK [" + capability + b"] ready\r\n")
                while line := self.rfile.readline():
                    tag, _, command = line.partition(b" ")
                    if command.upper().startswith(b"CAPABILITY"):
                        self.wfile.write(b"* " + capability + b"\r\n" + tag + b" OK done\r\n")
                        continue
                    if challenge and command.upper().startswith(b"AUTHENTICATE"):
                        self.wfile.write(b"+ " + challenge + b"\r\n")
                        self.rfile.readline()
                    self.wfile.write(tag + b" " + answer + b"\r\n")

        super().__init__(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.serve_forever, daemon=True).start()

    @property
    def address(self) -> str:
        return f"{self.server_address[0]}:{self.server_address[1]}"


class TestVandelaySignIn(UnitTestCase):
    """The real Vandelay, signing in to servers that refuse it and to ones it cannot reach."""

    def setUp(self) -> None:
        if not os.path.exists(os.path.join(vandelay.get_directory(), f"vandelay-{vandelay.VERSION}")):
            self.skipTest("no Vandelay in bin/")
        self.directory = tempfile.mkdtemp(prefix="vandelay-sign-in-")
        self.addCleanup(shutil.rmtree, self.directory, ignore_errors=True)

    def serve(self, server: socketserver.BaseServer) -> str:
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server.address

    def read(self, kind: str, url: str, sign_in: tuple[str, ...] = ("--auth-basic=me",)) -> vandelay.Run:
        archive = os.path.join(tempfile.mkdtemp(dir=self.directory), "archive.sqlite")
        arguments = ["import", kind, f"--url={url}", *sign_in, "--allow-cleartext", "--max-retries=0"]
        variable = "VANDELAY_TOKEN" if "--auth-bearer" in sign_in else "VANDELAY_PASSWORD"
        return vandelay.run_step(arguments, "a-secret", archive, 60, threads=4, variable=variable)

    def test_only_a_server_that_refuses_the_sign_in_is_told_from_one_not_reached(self) -> None:
        with socket.create_server(("127.0.0.1", 0)) as closed:
            closed_port = closed.getsockname()[1]
        imap, dav = "imap://{}", "http://{}/dav/"
        cases = (
            ("refused", "imap", imap, ImapListener(b"NO [AUTHENTICATIONFAILED] Invalid credentials"), True),
            ("app password", "imap", imap, ImapListener(b"NO [ALERT] Application-specific password"), True),
            ("busy", "imap", imap, ImapListener(b"NO [UNAVAILABLE] Try again later"), False),
            ("401", "caldav", dav, Listener("127.0.0.1", (401, {"WWW-Authenticate": "Basic"})), True),
            ("403", "carddav", dav, Listener("127.0.0.1", (403, {})), True),
            ("503", "caldav", dav, Listener("127.0.0.1", (503, {})), False),
        )
        for answer, kind, url, server, is_refused in cases:
            with self.subTest(kind=kind, answer=answer):
                read = self.read(kind, url.format(self.serve(server)))
                self.assertEqual((read.status, read.is_sign_in_refused), (2, is_refused), read.output)

        token = ("--auth-bearer", "--auth-user=me")
        master = ("--auth-basic=master", "--auth-as=me")
        no, busy = b"NO AUTHENTICATE failed.", b"NO [UNAVAILABLE] Try again later"
        why = b"eyJzdGF0dXMiOiI0MDAifQ=="
        other_ways = (
            ("token refused", "imap", imap, ImapListener(no, b"XOAUTH2"), token, True),
            ("token refused, saying why", "imap", imap, ImapListener(no, b"XOAUTH2", why), token, True),
            ("token refused as a bearer", "imap", imap, ImapListener(no, b"OAUTHBEARER"), token, True),
            ("busy", "imap", imap, ImapListener(busy, b"XOAUTH2"), token, False),
            ("no tokens taken", "imap", imap, ImapListener(no), token, True),
            ("master refused", "imap", imap, ImapListener(no), master, True),
            ("401", "caldav", dav, Listener("127.0.0.1", (401, {})), ("--auth-bearer",), True),
        )
        for answer, kind, url, server, sign_in, is_refused in other_ways:
            with self.subTest(kind=kind, answer=answer):
                read = self.read(kind, url.format(self.serve(server)), sign_in)
                self.assertEqual((read.status, read.is_sign_in_refused), (2, is_refused), read.output)
                self.assertNotIn("a-secret", read.output)
        read = self.read("imap", f"imap://127.0.0.1:{closed_port}")
        self.assertEqual((read.status, read.is_sign_in_refused), (2, False), read.output)


class TestEgress(UnitTestCase):
    """The proxy a calendar or contacts read goes through. Here 127.0.0.1 stands for the public
    internet, and every other address for Suite's own network."""

    def setUp(self) -> None:
        patcher = mock.patch.object(
            sources, "is_public_address", side_effect=lambda text: text == "127.0.0.1"
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    def listen(self, host: str, answer: tuple[int, dict[str, str]] = (200, {})) -> Listener:
        listener = Listener(host, answer)
        self.addCleanup(listener.server_close)
        self.addCleanup(listener.shutdown)
        return listener

    def ask(self, proxy: str, request: bytes, *, credential: str | None = None) -> bytes:
        """What the proxy answers ``request``, sent with the credential ``proxy`` names unless
        another is given, and what comes back through a tunnel it opens."""

        parts = urlsplit(proxy)
        token = parts.username if credential is None else credential
        authorization = f"Proxy-Authorization: Basic {base64.b64encode(f'{token}:'.encode()).decode()}"
        request = request.replace(b"\r\n", f"\r\n{authorization}\r\n".encode(), 1)
        with socket.create_connection((parts.hostname, parts.port), timeout=10) as client:
            client.sendall(request)
            answer = client.recv(4096)
            if answer.startswith(b"HTTP/1.1 200"):
                client.sendall(b"GET /through HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
                answer += client.recv(4096)
            return answer

    def test_a_token_address_is_reached_through_the_proxy_and_only_on_the_public_internet(self) -> None:
        public = self.listen("127.0.0.1")
        private = self.listen("127.0.0.2")

        grant = {"grant_type": "refresh_token"}
        with self.assertRaises(requests.exceptions.SSLError):
            oauth.post(f"https://{public.address}/token", grant)
        with self.assertRaises(requests.exceptions.ProxyError):
            oauth.post(f"https://{private.address}/token", grant)
        self.assertEqual(oauth.post(f"http://{public.address}/token", grant).status_code, 403)
        self.assertEqual((public.heard, private.heard), ([], []))

    def test_only_the_step_the_proxy_runs_for_can_use_it(self) -> None:
        public = self.listen("127.0.0.1")
        connect = f"CONNECT {public.address} HTTP/1.1\r\n\r\n".encode()

        with egress.serve({}) as environment, egress.serve({}) as other:
            proxy = environment["ALL_PROXY"]
            unsigned = self.ask(proxy, connect.replace(b"\r\n", b"\r\nX: y\r\n", 1), credential="")
            elsewhere = self.ask(proxy, connect, credential=urlsplit(other["ALL_PROXY"]).username)
            signed = self.ask(proxy, connect)

        self.assertTrue(unsigned.startswith(b"HTTP/1.1 403") and elsewhere.startswith(b"HTTP/1.1 403"))
        self.assertTrue(signed.startswith(b"HTTP/1.1 200"))
        self.assertEqual(public.heard, [("GET", "/through")])

    def test_a_host_that_cannot_be_looked_up_is_refused(self) -> None:
        with egress.serve({}) as environment:
            proxy = environment["ALL_PROXY"]
            answers = [
                self.ask(proxy, b"CONNECT " + host + b":443 HTTP/1.1\r\n\r\n")
                for host in (b"\xff\xfe.example.com", b"a" * 64 + b".example.com")
            ]

        self.assertEqual([answer[:12] for answer in answers], [b"HTTP/1.1 403"] * 2)

    def test_a_request_head_sent_slowly_is_cut_off_at_one_deadline(self) -> None:
        deadline = mock.patch.object(egress, "HEAD_TIMEOUT", 0.5)
        deadline.start()
        self.addCleanup(deadline.stop)

        with egress.serve({}) as environment:
            parts = urlsplit(environment["ALL_PROXY"])
            with socket.create_connection((parts.hostname, parts.port), timeout=5) as client:
                started = time.monotonic()
                with contextlib.suppress(OSError):
                    for byte in b"CONNECT example.com:443 HTTP/1.1\r\nX: " + b"y" * 40:
                        client.sendall(bytes([byte]))
                        time.sleep(0.1)
                    client.recv(4096)
                cut_off = time.monotonic() - started

        self.assertLess(cut_off, 2)

    def test_a_tunnel_still_open_is_closed_with_its_thread_as_the_proxy_stops(self) -> None:
        upstream = socket.create_server(("127.0.0.1", 0))
        self.addCleanup(upstream.close)
        before = set(threading.enumerate())

        with egress.serve({}) as environment:
            parts = urlsplit(environment["ALL_PROXY"])
            client = socket.create_connection((parts.hostname, parts.port), timeout=5)
            self.addCleanup(client.close)
            client.sendall(
                f"CONNECT 127.0.0.1:{upstream.getsockname()[1]} HTTP/1.1\r\n".encode()
                + b"Proxy-Authorization: Basic "
                + base64.b64encode(f"{parts.username}:".encode())
                + b"\r\n\r\n"
            )
            self.assertTrue(client.recv(4096).startswith(b"HTTP/1.1 200"))

        self.assertEqual(client.recv(4096), b"")
        started = set(threading.enumerate()) - before
        self.assertEqual([thread for thread in started if "process_request_thread" in thread.name], [])

    def test_a_tunnel_opens_only_to_an_address_on_the_public_internet(self) -> None:
        public, private = self.listen("127.0.0.1"), self.listen("127.0.0.2")

        with egress.serve({"NO_PROXY": "*", "https_proxy": "http://elsewhere:3128"}) as environment:
            proxy = environment["ALL_PROXY"]
            opened = self.ask(proxy, f"CONNECT {public.address} HTTP/1.1\r\n\r\n".encode())
            refused = self.ask(proxy, f"CONNECT {private.address} HTTP/1.1\r\n\r\n".encode())
            plain = self.ask(proxy, f"GET http://{private.address}/ HTTP/1.1\r\n\r\n".encode())

        self.assertEqual(environment, dict.fromkeys(("ALL_PROXY", "HTTPS_PROXY", "HTTP_PROXY"), proxy))
        self.assertRegex(proxy, r"^http://[\w-]{32}@127\.0\.0\.1:\d+$")
        self.assertRegex(opened, rb"^HTTP/1.1 200 Connection established\r\n\r\nHTTP/1.0 200 OK")
        self.assertEqual(public.heard, [("GET", "/through")])
        self.assertTrue(refused.startswith(b"HTTP/1.1 403") and plain.startswith(b"HTTP/1.1 403"))
        self.assertEqual(private.heard, [])

    def test_vandelay_does_not_follow_a_redirect_into_suites_own_network(self) -> None:
        binary = os.path.join(vandelay.get_directory(), f"vandelay-{vandelay.VERSION}")
        if not os.path.exists(binary):
            self.skipTest("no Vandelay in bin/")
        inside = self.listen("127.0.0.2")
        outside = self.listen("127.0.0.1", (301, {"Location": f"http://{inside.address}/internal/"}))
        archive = os.path.join(tempfile.mkdtemp(prefix="vandelay-egress-"), "archive.sqlite")
        self.addCleanup(shutil.rmtree, os.path.dirname(archive), ignore_errors=True)
        arguments = ["import", "caldav", f"--url=http://{outside.address}/dav/", "--auth-basic=me"]

        read = vandelay.run_step(
            [*arguments, "--allow-cleartext", "--max-retries=0"],
            "app-password",
            archive,
            60,
            is_proxied=True,
            threads=4,
        )

        self.assertEqual(read.status, vandelay.ExitStatus.CONNECTION)
        self.assertFalse(read.is_sign_in_refused)
        self.assertEqual(outside.heard[:1], [("PROPFIND", "/dav/")])
        self.assertEqual(inside.heard, [])
