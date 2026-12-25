"""Answer a Suite read the client already holds with an empty 304 (`after_request`).

The app reads the same lists again and again: every query is read again when
the window gets focus. Most of those answers have not changed. Mail's older
queries are POST requests, which have no conditional form, and stay whole.
Each JSON answer to a GET under `/api/suite/` therefore carries a weak `ETag`
of its bytes, and a client that sends it back in `If-None-Match` gets a 304.

The handler still runs, with its permission checks, so a 304 says that this
caller may read these exact bytes now. Answers stay `no-store`: the client
keeps them in the page's memory and never on disk.
"""

from werkzeug.wrappers import Request, Response

from suite.composition.http import ORIGINAL_PATH, PREFIX

SMALLEST_WORTH_COMPARING = 512


def answer_unchanged(request: Request, response: Response | None) -> None:
    """Tag a Suite JSON answer, and empty it when the client already has it."""
    if response is None or not _comparable(request, response):
        return
    response.headers.setdefault("Cache-Control", "no-store")
    response.add_etag(weak=True)
    response.make_conditional(request)


def _comparable(request: Request, response: Response) -> bool:
    return (
        request.method == "GET"
        and response.status_code == 200
        and request.environ.get(ORIGINAL_PATH, request.path).startswith(PREFIX)
        and response.mimetype == "application/json"
        and not response.is_streamed
        and not response.direct_passthrough
        and (response.content_length or len(response.get_data())) >= SMALLEST_WORTH_COMPARING
    )
