"""Download a file over several connections, as one is slow between the box and GitHub's storage: fetch.py <url> <file>"""

import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

PARTS = 8
ATTEMPTS = 20


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: object) -> None:
        """Leave the redirect to the caller: the storage URL is signed and refuses GitHub's token."""


def signed_url(url: str) -> str:
    """Exchange the API's artifact URL for the storage URL it redirects to."""
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {os.environ['GH_TOKEN']}"})
    # The API lists an artifact a moment before it can serve it.
    for _ in range(ATTEMPTS):
        try:
            urllib.request.build_opener(NoRedirect).open(request)
        except urllib.error.HTTPError as answer:
            if answer.status == 302:
                return answer.headers["Location"]
        time.sleep(0.5)

    raise RuntimeError(f"{url} did not redirect to a file")


def fetch(url: str, path: str) -> None:
    """Write the file at `url` to `path`, a range per connection."""

    def part(first: int, last: int) -> tuple[bytes, str]:
        request = urllib.request.Request(url, headers={"Range": f"bytes={first}-{last}"})
        with urllib.request.urlopen(request) as answer:
            return answer.read(), answer.headers["Content-Range"]

    _, content_range = part(0, 0)
    size = int(content_range.rpartition("/")[2])
    step = size // PARTS + 1
    starts = range(0, size, step)
    with ThreadPoolExecutor(PARTS) as pool, open(path, "wb") as file:
        for data, _ in pool.map(lambda first: part(first, min(first + step, size) - 1), starts):
            file.write(data)


fetch(signed_url(sys.argv[1]), sys.argv[2])
