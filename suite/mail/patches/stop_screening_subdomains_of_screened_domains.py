import frappe

from suite.mail.doctype.sieve_script.sieve_script import enqueue_automation_sieve_rebuilds


def execute() -> None:
    """Regenerate the automation Sieve script of every account that screens a whole domain, so an
    '@domain' rule, trusted or blocked, covers that domain only. A script built while such a rule
    also covered the domain's subdomains still matches them.

    Each account keeps its stored script until something rebuilds it, and nothing does on a schedule.
    A global '@domain' rule is in every account's script, so one of those rebuilds every account;
    otherwise only accounts with an '@domain' rule of their own are rebuilt. Rebuilding is idempotent
    and refreshes content only.

    Deferred to a background job: regeneration needs a live JMAP session per account, which is not
    reliably reachable during ``bench migrate``.
    """

    frappe.enqueue(rebuild_accounts_screening_domains, queue="long", enqueue_after_commit=True)


def rebuild_accounts_screening_domains() -> None:
    """Fan the accounts whose script matches an '@domain' rule out into long-queue rebuild batches."""

    enqueue_automation_sieve_rebuilds(
        get_accounts_screening_domains(), job_id_prefix="stop-screening-subdomains-of-screened-domains"
    )


def get_accounts_screening_domains() -> list[str]:
    """Every JMAP account when a global '@domain' rule exists, else the accounts with one of their own."""

    domain_rule = {"email": ["like", "@%"]}
    if frappe.db.exists("Screened Email Address", {**domain_rule, "account": ("is", "not set")}):
        return frappe.get_all("JMAP Account", pluck="name")

    accounts = frappe.get_all(
        "Screened Email Address", filters={**domain_rule, "account": ("is", "set")}, pluck="account"
    )
    return list(dict.fromkeys(accounts))
