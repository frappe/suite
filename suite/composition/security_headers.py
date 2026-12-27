"""Give every response the site's security headers (`after_request`).

This hook is the one place the site writes these headers:

- `X-Content-Type-Options: nosniff` and
  `Referrer-Policy: strict-origin-when-cross-origin`.
- A frame policy. By default every response may be framed by the site
  alone, with `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` for
  browsers that predate `frame-ancestors`. A site that lists origins under
  `embed_frame_ancestors` in its `site_config.json` lets those origins frame
  a Drive page, a document under `/d/`, a Drive API answer, a method call,
  and a Drive file's PDF shown in place. Every other response stays
  site-only.
- `Content-Security-Policy-Report-Only`: the policy the frontend is meant to
  meet. A browser reports what breaks it and blocks nothing. It allows the
  inline boot scripts and styles of the app pages, WebAssembly (IronCalc,
  hash-wasm, MediaPipe), MediaPipe's files on jsDelivr, workers from the site
  and from `blob:` (Sentry Replay), remote images and fonts in mail, and
  connections to any HTTPS host, because the Sentry DSN, Flock, the push
  relay and object storage are each configured per site. A plain HTTP site
  also allows `http:` and `ws:` for its development servers.

An endpoint keeps a header it set itself, on the response or in
`frappe.local.response_headers`, which Frappe copies onto the response after
this hook. An endpoint that set `Content-Security-Policy` or
`X-Frame-Options` owns its framing, so a sandboxed download (WebDAV bytes, a
push notification's picture) gets no frame policy and no report-only policy.

`embed_frame_ancestors` is a JSON list of origins, each `https://host` or
`http://host`, with an optional `:port`:

    "embed_frame_ancestors": ["https://portal.example.com", "https://docs.example.com"]

Any other shape is ignored, and so is any item that is not such an origin: a
path, `*`, a scheme such as `data:`, or text that could end the directive or
the header. A wrong config therefore leaves the site-only policy in place and
never adds a source or a directive. With no origins configured, the hook does
not look at the path or the database to decide the frame policy.

An embeddable response never gets `X-Frame-Options`. The bench's nginx adds
`X-Frame-Options: SAMEORIGIN` to every response by itself; a browser ignores
that header when the response names its `frame-ancestors`.

A Drive file's PDF ends at `/private/files/<blob>/<name>`, the signed URL Drive's
content route redirects to when the storage driver has no URL of its own. A
frame policy applies to every response in a frame, so that PDF needs the same
ancestors as the Drive page that frames it. Only an inline PDF whose blob a
Drive node holds is embeddable. A PDF is inline when its `Content-Disposition`
says so, or when it has none and nginx serves it through `X-Accel-Redirect`,
which Frappe sends without a disposition unless the file is a download. Every
other private file, a PDF saved as a download, and other types shown inline
keep the site-only policy. When the lookup of the blob fails, the PDF keeps
the site-only policy too, and the response still gets the site headers.

Only a page, a script or an SVG gets the report-only policy: a browser applies
it to a document or a worker, and it is a kilobyte that every JSON answer and
file would otherwise repeat. Desk pages get none:
the desk evaluates scripts at runtime, so every desk page would report.

Paths are matched as the client sent them: by the time this runs,
`suite.composition.http` has rewritten an `/api/suite/...` request to
`/api/v2/method/...`.
"""

import re

import frappe
from frappe.storage.url import PRIVATE_PREFIX, parse_blob_url
from werkzeug.datastructures import Headers
from werkzeug.wrappers import Request, Response

from suite.composition.http import ORIGINAL_PATH

EMBED_FRAME_ANCESTORS_KEY = "embed_frame_ancestors"
ORIGIN = re.compile(r"https?://[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*(?::[0-9]{1,5})?")
EMBEDDABLE_ROOTS = ("/drive", "/d", "/api/method", "/api/suite/drive")
NON_EMBEDDABLE_PREFIXES = ("/api/method/frappe.", "/api/method/login", "/api/method/logout")
DESK_ROOTS = ("/app", "/desk")
POLICY_TYPES = frozenset(
    ("text/html", "application/xhtml+xml", "image/svg+xml", "text/javascript", "application/javascript")
)
EMBEDDABLE_FILE_TYPE = "application/pdf"

SITE_HEADERS = (
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "strict-origin-when-cross-origin"),
)

Directive = tuple[str, tuple[str, ...]]

REPORTED_DIRECTIVES: tuple[Directive, ...] = (
    ("default-src", ("'self'",)),
    ("script-src", ("'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", "https://cdn.jsdelivr.net")),
    ("style-src", ("'self'", "'unsafe-inline'")),
    ("img-src", ("*", "data:", "blob:")),
    ("font-src", ("*", "data:", "blob:")),
    ("worker-src", ("'self'", "blob:")),
    ("manifest-src", ("'self'",)),
    ("object-src", ("'none'",)),
    ("base-uri", ("'self'",)),
)
SECURE_REMOTE = ("https:",)
PLAIN_REMOTE = ("http:", "https:")
SECURE_SOCKETS = ("wss:",)
PLAIN_SOCKETS = ("ws:", "wss:")


def apply_security_headers(request: Request, response: Response | None) -> None:
    """Add the site's security headers to a response, keeping any the endpoint set."""
    if response is None:
        return
    pending: Headers = frappe.local.response_headers
    owns_framing = _present("Content-Security-Policy", response, pending) or _present(
        "X-Frame-Options", response, pending
    )
    for name, value in SITE_HEADERS:
        _default(name, value, response, pending)

    path = request.environ.get(ORIGINAL_PATH, request.path)
    origins = _embed_frame_ancestors()
    embeddable = (
        bool(origins)
        and not _blocked_embed(path)
        and (_within(path, EMBEDDABLE_ROOTS) or _is_drive_pdf(path, response))
    )
    if not embeddable:
        _default("X-Frame-Options", "SAMEORIGIN", response, pending)
    if owns_framing:
        return

    ancestors = (*origins, "'self'") if embeddable else ("'self'",)
    response.headers["Content-Security-Policy"] = _policy((("frame-ancestors", ancestors),))
    if (response.mimetype or "").lower() in POLICY_TYPES and not _within(path, DESK_ROOTS):
        reported = _policy((*_reported_directives(_is_secure(request)), ("frame-ancestors", ancestors)))
        _default("Content-Security-Policy-Report-Only", reported, response, pending)


def _embed_frame_ancestors() -> tuple[str, ...]:
    conf = getattr(frappe.local, "conf", None)
    configured = conf.get(EMBED_FRAME_ANCESTORS_KEY) if isinstance(conf, dict) else None
    if not isinstance(configured, list | tuple):
        return ()
    origins = (item.strip() for item in configured if isinstance(item, str))
    return tuple(origin for origin in origins if ORIGIN.fullmatch(origin))


def _is_drive_pdf(path: str, response: Response) -> bool:
    if (response.mimetype or "").lower() != EMBEDDABLE_FILE_TYPE or not path.startswith(PRIVATE_PREFIX):
        return False
    if not _is_inline(response):
        return False
    blob = parse_blob_url(path)
    if blob is None:
        return False
    try:
        return bool(frappe.db.exists("Drive Node", {"blob": blob[1]}))
    except Exception:
        return False


def _is_inline(response: Response) -> bool:
    disposition = response.headers.get("Content-Disposition")
    if disposition is None:
        return "X-Accel-Redirect" in response.headers
    return disposition.partition(";")[0].strip().lower() == "inline"


def _reported_directives(secure: bool) -> tuple[Directive, ...]:
    remote = SECURE_REMOTE if secure else PLAIN_REMOTE
    sockets = SECURE_SOCKETS if secure else PLAIN_SOCKETS
    return (
        *REPORTED_DIRECTIVES,
        ("connect-src", ("'self'", *remote, *sockets)),
        ("media-src", ("'self'", "blob:", "data:", *remote)),
        ("frame-src", ("'self'", *remote)),
    )


def _policy(directives: tuple[Directive, ...]) -> str:
    return "; ".join(f"{name} {' '.join(sources)}" for name, sources in directives)


def _is_secure(request: Request) -> bool:
    forwarded = request.headers.get("X-Forwarded-Proto", "")
    return request.scheme == "https" or forwarded.lower() == "https"


def _within(path: str, roots: tuple[str, ...]) -> bool:
    return any(path == root or path.startswith(f"{root}/") for root in roots)


def _blocked_embed(path: str) -> bool:
    return any(path == prefix or path.startswith(prefix) for prefix in NON_EMBEDDABLE_PREFIXES)


def _present(name: str, response: Response, pending: Headers) -> bool:
    return name in response.headers or name in pending


def _default(name: str, value: str, response: Response, pending: Headers) -> None:
    if not _present(name, response, pending):
        response.headers[name] = value
