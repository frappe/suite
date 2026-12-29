import frappe
from frappe.utils import create_batch

from suite.mail.store import Entity, get_data_store
from suite.mail.utils import log_mail_error
from suite.utils import enqueue_job

_ACCOUNTS_PER_JOB = 25


def execute() -> None:
    """Forget what each message was found to react with, so the next read works it out again.

    A Gmail reaction quotes the mail it reacts to, and one whose text ran past the part of it that
    is read was kept as an ordinary reply. That answer has no expiry, so without this the reactions
    already received would stay messages. The accounts are fanned out into long-queue jobs rather
    than written to during migrate.
    """

    accounts = frappe.db.get_all("JMAP Account", {}, pluck="name")
    for i, batch in enumerate(create_batch(accounts, _ACCOUNTS_PER_JOB)):
        enqueue_job(
            forget_kept_reactions,
            job_id=f"forget-kept-reactions::{i}",
            deduplicate=True,
            queue="long",
            timeout=3600,
            accounts=batch,
        )


def forget_kept_reactions(accounts: list[str]) -> None:
    """Forget each account's answers, one account's failure not stopping the rest."""

    for account in accounts:
        try:
            get_data_store(account).delete_all(Entity.EMAIL_REACTION)
        except Exception:
            log_mail_error(
                f"Failed to forget kept reactions for account {account}",
                frappe.get_traceback(with_context=True),
            )
