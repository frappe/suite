"""One composition, one draft, one send. A composer names its composition with a `draft_key` on every
save and send, so a client that lost an answer can ask again and end up where the answer would have
left it. Each save replaces a draft under a new id, so without the key a retry can't tell which draft
is its own: it would make a second one, or send twice."""

import json
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from hashlib import sha256

import frappe
from bs4 import BeautifulSoup
from frappe import _
from redis.exceptions import LockError

ANSWER_TTL = 7 * 24 * 60 * 60
LOCK_TIMEOUT = 150
LOCK_WAIT = 30
MAX_KEY_LENGTH = 64


def _cache_key(account: str, draft_key: str) -> str:
    return f"mail:draft_key:{frappe.session.user}:{account}:{draft_key[:MAX_KEY_LENGTH]}"


def last_answer(account: str, draft_key: str | None) -> dict | None:
    """What this composition was last told, if anything, within the week a closed laptop may
    take to ask again."""

    return frappe.cache.get_value(_cache_key(account, draft_key)) if draft_key else None


def words_of(
    to: list[dict],
    cc: list[dict],
    bcc: list[dict],
    subject: str | None,
    html_body: str | None,
    attachments: list[dict] | None,
) -> str:
    """What a reader would tell two versions of a mail apart by. The composer writes its HTML a little
    differently for a save and for a send, so the markup itself is left out."""

    body = BeautifulSoup(html_body or "", "html.parser")
    seen = [
        *([(row.get("email") or "").lower() for row in rows] for rows in (to, cc, bcc)),
        (subject or "").strip(),
        "".join(body.get_text().split()),
        [link["href"] for link in body.find_all("a", href=True) if not link["href"].startswith("mailto:")],
        len(body.find_all("img")),
        [row.get("filename") for row in attachments or [] if row.get("disposition") != "inline"],
    ]
    return sha256(json.dumps(seen).encode()).hexdigest()


def answer_for_sent(earlier: dict, words: str) -> dict:
    """The answer to a request about a mail that already went out, and whether it went out saying
    something else, so the composer can keep what was written since."""

    answer = {key: value for key, value in earlier.items() if key != "words"}
    return {**answer, "sent_other_words": earlier.get("words") != words}


def remember_answer(account: str, draft_key: str | None, answer: dict, words: str | None = None) -> None:
    """Keeps where the composition now stands. A send the server refused still left a draft under a
    new id, in place of the one before, so that is remembered as a draft."""

    if not draft_key or not answer["id"]:
        return
    if answer["status"] == "Failed to Submit":
        answer = {**answer, "status": "Drafted", "error": None}
    if answer["status"] in ("Drafted", "Submitted"):
        frappe.cache.set_value(
            _cache_key(account, draft_key), {**answer, "words": words}, expires_in_sec=ANSWER_TTL
        )


@contextmanager
def one_request_at_a_time(account: str, draft_key: str | None) -> Iterator[None]:
    """Makes a retry wait for the try it repeats, then pick up from its answer. The client gives up
    on a request after 30 seconds, and the mail server can take longer than that, so both can be
    running at once: each would start from the same last answer and leave a draft or a send of its own."""

    if not draft_key:
        yield
        return

    name = f"{frappe.local.site}:{_cache_key(account, draft_key)}:lock"
    lock = frappe.cache.lock(name, timeout=LOCK_TIMEOUT)
    if not lock.acquire(blocking=True, blocking_timeout=LOCK_WAIT):
        frappe.throw(
            _("This draft is still being saved. Try again in a moment."), frappe.TooManyRequestsError
        )
    try:
        yield
    finally:
        with suppress(LockError):
            lock.release()
