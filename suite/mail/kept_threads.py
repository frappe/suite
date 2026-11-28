"""Long conversations kept between reads, as their messages' skeletons.

Stalwart reads a message for about 0.8 ms whatever is asked of it, and Thread/get costs as much, so
a list showing a conversation of thousands of messages spent seconds on every read reading them all
again (implementation.md §Stage 4: long conversations). A conversation of `LONG` messages or more is
kept here with the Email state it was read at, and brought up to date by Email/changes since that
state, in the round trip that would have read it (see suite.mail.conversations).

A kept conversation holds every change up to its state, and maybe some after it: applying a change
again gives the same messages, so two reads that write one conversation at once leave it right
either way. One that can't be brought up to date, its state too old or its changes too many, is
read again whole.
"""

from typing import TypedDict

from suite.mail.store import Entity, get_data_store

# The fewest messages a conversation is kept for: below it, reading it costs less than keeping it.
LONG = 100


class Kept(TypedDict):
    """A conversation as kept: its messages' skeletons, as JMAP gives them, and the Email state
    they hold every change up to."""

    state: str
    emails: list[dict]


def held(account: str, thread_ids: list[str]) -> dict[str, Kept]:
    """The conversations of `thread_ids` that are kept, by thread id."""

    if not thread_ids:
        return {}
    kept = get_data_store(account).get_many(Entity.KEPT_THREAD, thread_ids)
    return {thread_id: value for thread_id, value in kept.items() if value}


def holds_any(account: str) -> bool:
    """Whether the account keeps any conversation, which a list then reads in two round trips."""

    return get_data_store(account).count(Entity.KEPT_THREAD) > 0


def keep(account: str, threads: dict[str, Kept]) -> None:
    """Keep the long ones of `threads`, and let go of the rest: a kept conversation that lost
    messages may be short now, or gone."""

    long = {thread_id: kept for thread_id, kept in threads.items() if len(kept["emails"]) >= LONG}
    store = get_data_store(account)
    if long:
        store.set_many(Entity.KEPT_THREAD, long)
    if short := [thread_id for thread_id in threads if thread_id not in long]:
        store.delete_many(Entity.KEPT_THREAD, short)


def forget(account: str, thread_ids: list[str]) -> None:
    get_data_store(account).delete_many(Entity.KEPT_THREAD, thread_ids)


def brought_up(
    kept: dict[str, Kept], destroyed: list[str], changed: list[dict], state: str
) -> dict[str, Kept]:
    """`kept`, every conversation of it at one state, as of `state`: without the mail `destroyed`
    since, and with the mail created or updated since (`changed`, as skeletons) put in or in place."""

    gone = set(destroyed)
    changed_in: dict[str, dict[str, dict]] = {}
    for email in changed:
        changed_in.setdefault(email["threadId"], {})[email["id"]] = email
    brought: dict[str, Kept] = {}
    for thread_id, conversation in kept.items():
        emails = {email["id"]: email for email in conversation["emails"] if email["id"] not in gone}
        emails.update(changed_in.get(thread_id, {}))
        brought[thread_id] = Kept(state=state, emails=list(emails.values()))
    return brought
