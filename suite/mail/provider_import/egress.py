"""A proxy on the loopback address through which Vandelay's HTTP reaches only the public internet.

Vandelay follows redirects, to any host and port, and a name can resolve differently from one
lookup to the next, so checking the server before a step does not bound where the step connects.
Vandelay sends its HTTP through the proxy its environment names, as a ``CONNECT`` tunnel even
for plain HTTP. This proxy looks each host up itself, opens a tunnel only when every address is on
the public internet, and connects to the address it checked. Anything else is refused with 403,
as is a request without the credential the proxy was started with: only the step it runs for
knows it.
"""

import base64
import contextlib
import hmac
import re
import secrets
import select
import socket
import socketserver
import threading
import time
from collections.abc import Iterator

from suite.mail.provider_import.sources import LookupFailedError, PrivateAddressError, get_public_addresses

CONNECT_TIMEOUT = 10
HEAD_TIMEOUT = 10
IDLE_TIMEOUT = 5 * 60
MAX_TUNNELS = 32
MAX_HEAD_BYTES = 8 * 1024
RELAY_BYTES = 64 * 1024
CONNECT = re.compile(rb"^CONNECT ([^\s:\[\]]+|\[[0-9a-fA-F:.]+\]):(\d{1,5}) HTTP/1\.[01]\r\n")
PROXY_AUTHORIZATION = re.compile(rb"\r\nProxy-Authorization: *([^\r]*)\r\n", re.IGNORECASE)
REFUSED = b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
OPENED = b"HTTP/1.1 200 Connection established\r\n\r\n"
ROUTED = ("ALL_PROXY", "HTTPS_PROXY", "HTTP_PROXY")
PROXY_VARIABLES = (*ROUTED, "NO_PROXY")


@contextlib.contextmanager
def serve(environment: dict[str, str]) -> Iterator[dict[str, str]]:
    """Runs the proxy while the block runs, and gives ``environment`` with it as the only proxy.

    Every tunnel still open when the block ends is closed, and its thread has ended.
    """

    token = secrets.token_urlsafe(24)
    with Server(("127.0.0.1", 0), Tunnel, token) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            address = f"http://{token}@127.0.0.1:{server.server_address[1]}"
            kept = {name: value for name, value in environment.items() if name.upper() not in PROXY_VARIABLES}
            yield {**kept, **dict.fromkeys(ROUTED, address)}
        finally:
            server.shutdown()
            server.close_clients()


class Server(socketserver.ThreadingTCPServer):
    """Tunnels on the loopback address for the one step that holds ``token``."""

    block_on_close = True

    def __init__(
        self, address: tuple[str, int], handler: type[socketserver.BaseRequestHandler], token: str
    ) -> None:
        super().__init__(address, handler)
        self.slots = threading.BoundedSemaphore(MAX_TUNNELS)
        self.credential = b"Basic " + base64.b64encode(f"{token}:".encode())
        self.clients: set[socket.socket] = set()
        self.clients_lock = threading.Lock()

    def process_request(self, request: socket.socket, client_address: tuple[str, int]) -> None:
        with self.clients_lock:
            self.clients.add(request)
        super().process_request(request, client_address)

    def shutdown_request(self, request: socket.socket) -> None:
        with self.clients_lock:
            self.clients.discard(request)
        super().shutdown_request(request)

    def close_clients(self) -> None:
        """Ends every tunnel still open: its thread sees the client gone and stops relaying."""

        with self.clients_lock:
            for client in self.clients:
                with contextlib.suppress(OSError):
                    client.shutdown(socket.SHUT_RDWR)

    def is_authorized(self, head: bytes) -> bool:
        given = PROXY_AUTHORIZATION.search(head)
        return bool(given) and hmac.compare_digest(given[1].strip(), self.credential)


class Tunnel(socketserver.BaseRequestHandler):
    """One ``CONNECT``: refused, or relayed byte for byte until either side ends or idles."""

    server: Server

    def handle(self) -> None:
        if not self.server.slots.acquire(blocking=False):
            self.request.sendall(REFUSED)
            return
        try:
            head = read_head(self.request, time.monotonic() + HEAD_TIMEOUT)
            self.request.settimeout(CONNECT_TIMEOUT)
            upstream = open_upstream(head) if self.server.is_authorized(head) else None
            if upstream is None:
                self.request.sendall(REFUSED)
                return
            with upstream:
                self.request.sendall(OPENED)
                relay(self.request, upstream)
        except OSError:
            return
        finally:
            self.server.slots.release()


def read_head(client: socket.socket, deadline: float) -> bytes:
    """The request up to its blank line, or what came before the client stopped or overran.

    The whole head must arrive by ``deadline``, so a client that sends it slowly does not hold a
    tunnel's slot: ``TimeoutError`` once it passes.
    """

    head = b""
    while b"\r\n\r\n" not in head and len(head) < MAX_HEAD_BYTES:
        left = deadline - time.monotonic()
        if left <= 0:
            raise TimeoutError
        client.settimeout(left)
        received = client.recv(MAX_HEAD_BYTES - len(head))
        if not received:
            break
        head += received
    return head


def open_upstream(head: bytes) -> socket.socket | None:
    """A connection to the host a ``CONNECT`` names, at an address it was checked to be public at."""

    request = CONNECT.match(head)
    if not request or not head.endswith(b"\r\n\r\n"):
        return None
    port = int(request[2])
    if not 0 < port < 2**16:
        return None
    try:
        addresses = get_public_addresses(request[1].decode("ascii").strip("[]"), port)
    except (UnicodeError, LookupFailedError, PrivateAddressError):
        return None
    for family, kind, protocol, _name, address in addresses:
        upstream = socket.socket(family, kind, protocol)
        upstream.settimeout(CONNECT_TIMEOUT)
        try:
            upstream.connect(address)
        except OSError:
            upstream.close()
            continue
        return upstream
    return None


def relay(client: socket.socket, upstream: socket.socket) -> None:
    """Passes bytes both ways until one side closes, or neither sends for ``IDLE_TIMEOUT``."""

    peers = {client: upstream, upstream: client}
    while True:
        readable, _, _ = select.select(list(peers), [], [], IDLE_TIMEOUT)
        if not readable:
            return
        for side in readable:
            received = side.recv(RELAY_BYTES)
            if not received:
                return
            peers[side].sendall(received)
