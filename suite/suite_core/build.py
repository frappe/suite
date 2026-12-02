"""Tell open tabs which frontend build the server runs.

The frontend build stamps its build time into `suite.html`. Every response
carries it as `X-Suite-Build`, so a tab on an older bundle can offer a
reload. Suite Settings' `min_builds` names, per product, the oldest build that
may still edit it, and travels as `X-Suite-Min-Builds`.

Backend error reports carry the Suite version as the `suite_version` tag.
"""

import json
import os
import re

import frappe
import sentry_sdk
from werkzeug.wrappers import Response

from suite import __version__

PACKAGE_DIR = os.path.dirname(os.path.dirname(__file__))
PAGE_PATH = os.path.join(PACKAGE_DIR, "www", "suite.html")
BUILD_STAMP = re.compile(r'<meta name="suite-build" content="(\d+)"')

_page_cache = {"mtime": None, "build": None}


def current_build() -> str | None:
    """Read the build stamp of the served `suite.html`, rereading it only when the file changes."""
    try:
        mtime = os.stat(PAGE_PATH).st_mtime
    except OSError:
        return None

    if _page_cache["mtime"] != mtime:
        with open(PAGE_PATH) as page:
            html = page.read()

        build_match = BUILD_STAMP.search(html)
        build = build_match and build_match.group(1)
        _page_cache.update(mtime=mtime, build=build)

    return _page_cache["build"]


def after_request(response: Response) -> None:
    """Stamp the response with the server's build and each product's oldest editing build."""
    build = current_build()
    if build:
        response.headers["X-Suite-Build"] = build

    settings = frappe.get_cached_doc("Suite Settings")
    min_builds = settings.get("min_builds")
    if min_builds:
        parsed = frappe.parse_json(min_builds)
        response.headers["X-Suite-Min-Builds"] = json.dumps(parsed)


def tag_error_reports() -> None:
    """Tag the Sentry events of this request or job with the Suite version.

    Frappe sets the Sentry release to its own version, so the tag is what names
    the Suite build behind a backend error. `set_tag` is the one call that both
    Sentry SDK 1, which Frappe 16 ships, and SDK 2 have.
    """
    sentry_sdk.set_tag("suite_version", __version__)
