from datetime import UTC, datetime

import frappe
from frappe import _
from frappe.utils import create_batch

from suite.mail.kept_threads import let_go_of_unread
from suite.mail.store import Entity, get_account_namespace, get_data_store
from suite.mail.utils import log_mail_error
from suite.store import get_data_base_path, list_namespaces
from suite.utils import enqueue_job

BYTES_PER_MB = 1024 * 1024

# Records per read or write, bounding memory and how long the LMDB writer lock is held.
_BATCH_SIZE = 500

_ACCOUNTS_PER_JOB = 25


def enforce_message_cache_quotas() -> None:
    """Fan accounts that have a store out into long-queue jobs. Those with no limit only get stale
    stamps dropped. Opening a store creates it, so accounts without one are left out."""

    stores = set(list_namespaces(get_data_base_path()))
    accounts = [
        (account, quota_mb)
        for account, quota_mb in frappe.db.get_all(
            "JMAP Account", fields=["name", "message_cache_quota_mb"], as_list=True
        )
        if get_account_namespace(account) in stores
    ]
    for i, batch in enumerate(create_batch(accounts, _ACCOUNTS_PER_JOB)):
        enqueue_job(
            enforce_quotas,
            job_id=f"enforce-message-cache-quotas::{i}",
            deduplicate=True,
            queue="long",
            timeout=3600,
            quotas=dict(batch),
        )


def enforce_quotas(quotas: dict[str, int]) -> None:
    """Enforce each account's quota in MB, and let go of the conversations it kept that went unread
    (see suite.mail.kept_threads), one account's failure not stopping the rest."""

    for account, quota_mb in quotas.items():
        try:
            MessageCacheQuota(account).enforce(quota_mb)
            let_go_of_unread(account)
        except Exception:
            log_mail_error(
                _("Failed to enforce message cache quota for account {0}").format(account),
                frappe.get_traceback(with_context=True),
            )


def record_message_access(account: str, ids: list[str]) -> None:
    """Note that these messages were read. Never breaks the read."""

    try:
        MessageCacheQuota(account).record_access(ids)
    except Exception:
        log_mail_error(_("Failed to record message access"), frappe.get_traceback(with_context=True))


class MessageCacheQuota:
    """Keeps an account's cached messages within a size, evicting the least recently accessed."""

    def __init__(self, account: str) -> None:
        self.store = get_data_store(account)

    def record_access(self, ids: list[str]) -> None:
        """Stamp messages with today. Eviction is daily, so a day is precise enough and each
        message costs at most one write a day."""

        today = datetime.now(UTC).date().isoformat()
        stamps = self.store.get_many(Entity.EMAIL_ACCESS, ids)
        if stale := {id: today for id, stamp in stamps.items() if stamp != today}:
            self.store.set_many(Entity.EMAIL_ACCESS, stale)

    def enforce(self, quota_mb: int) -> int:
        """Drop stale stamps and evict down to `quota_mb`, where 0 means no limit. Returns how many
        messages went."""

        # Stamps first: a message is cached before it is stamped, so any stamp without a message
        # in the later read really has lost its message.
        stamps = self.store.scan(Entity.EMAIL_ACCESS)
        sizes = self.store.get_value_sizes(Entity.EMAIL)
        self.store.delete_many(Entity.EMAIL_ACCESS, [id for id in stamps if id not in sizes])

        excess = sum(sizes.values()) - quota_mb * BYTES_PER_MB
        if not quota_mb or excess <= 0:
            return 0

        stamps |= self.backfill_stamps([id for id in sizes if id not in stamps])
        victims = self.get_eviction_candidates(sizes, stamps, excess)
        self.evict(victims)
        self.store.logger.info(
            "message-cache-evicted",
            evicted=len(victims),
            freed_bytes=sum(sizes[id] for id in victims),
            quota_mb=quota_mb,
        )
        return len(victims)

    def evict(self, ids: list[str]) -> None:
        """Remove messages, marked so a later re-fetch can't overwrite newer names in the index."""

        for batch in create_batch(ids, _BATCH_SIZE):
            self.store.set_many(Entity.EVICTED_EMAIL, dict.fromkeys(batch, True))
            self.store.delete_many(Entity.EMAIL, batch)
            self.store.delete_many(Entity.EMAIL_ACCESS, batch)

    def backfill_stamps(self, ids: list[str]) -> dict[str, str]:
        """Date messages cached before access tracking by when they arrived.

        Only the date is read of each, a batch at a time: their bodies are never decoded, nor one
        read transaction held over the whole cache (P7).
        """

        stamps: dict[str, str] = {}
        for batch in create_batch(ids, _BATCH_SIZE):
            dates = self.store.get_field_many(Entity.EMAIL, batch, "received_at")
            found = {id: (date or "")[:10] for id, date in dates.items()}
            self.store.set_many(Entity.EMAIL_ACCESS, found)
            stamps |= found

        return stamps

    def get_eviction_candidates(
        self, sizes: dict[str, int], stamps: dict[str, str], excess: int
    ) -> list[str]:
        """The oldest-accessed messages that together free at least `excess` bytes."""

        victims = []
        for id in sorted(sizes, key=lambda id: (stamps.get(id, ""), id)):
            if excess <= 0:
                break

            victims.append(id)
            excess -= sizes[id]

        return victims
