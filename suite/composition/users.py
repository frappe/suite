"""Cross-product User lifecycle dispatch."""


def after_insert(doc, method: str | None = None) -> None:
    from suite.composition.guests import is_guest_doc

    if is_guest_doc(doc):
        return
    from suite.drive.install import after_user_insert
    from suite.mail.events import create_user_settings

    after_user_insert(doc, method)
    create_user_settings(doc, method)
    if doc.name not in ("Guest", "Administrator"):
        from suite.composition.welcome import mark_new_person
        from suite.suite_core.storage import initialize_user_limit

        initialize_user_limit(doc.name)
        mark_new_person(doc.name)


def before_insert(doc, method: str | None = None) -> None:
    if doc.desk_theme in (None, "", "Light"):
        doc.desk_theme = "Automatic"
    from suite.composition.guests import GUEST_ROLE, MEMBER_ROLE, invited_as_guest, is_guest_doc

    if is_guest_doc(doc) or invited_as_guest(doc.email):
        doc.set("roles", [row for row in doc.get("roles") or [] if row.role != MEMBER_ROLE])
        from suite.utils.user import assign_role

        assign_role(doc, GUEST_ROLE)


def on_trash(doc, method: str | None = None) -> None:
    from suite.drive.install import on_user_trash
    from suite.mail.events import (
        delete_account,
        delete_account_exports,
        delete_provider_imports,
        delete_user_accounts,
        delete_user_settings,
    )
    from suite.suite_core import security

    on_user_trash(doc, method)
    delete_account(doc, method)
    delete_provider_imports(doc, method)
    delete_account_exports(doc, method)
    delete_user_accounts(doc, method)
    delete_user_settings(doc, method)
    security.delete_user_security_data(doc.name)


def before_save(doc, method: str | None = None) -> None:
    """Readiness comes before enabling User or unlocking external Mail access.

    A Guest is never an Admin, and has no mailbox to be ready.
    """
    if doc.name in ("Guest", "Administrator"):
        return
    from suite.composition.guests import is_guest_doc, refuse_guest_admin

    refuse_guest_admin(doc)
    if doc.flags.in_insert:
        return
    from suite import drive, mail
    from suite.suite_core.administration import guard_user_change

    previous = doc.get_doc_before_save()
    was_admin = previous and any(row.role == "Suite Admin" for row in previous.roles)
    is_admin = any(row.role == "Suite Admin" for row in doc.roles)
    if previous and was_admin != is_admin:
        guard_user_change(doc.name, is_admin=is_admin)
    if not doc.has_value_changed("enabled"):
        return
    guard_user_change(doc.name, enabled=bool(doc.enabled))
    if not doc.enabled:
        doc.api_key = None
        doc.api_secret = None
        import frappe

        frappe.db.delete("OAuth Bearer Token", {"user": doc.name})
    if doc.enabled and not is_guest_doc(doc) and mail.is_directory_configured():
        from suite.suite_core.account_state import read

        if read(doc.name).get("status") in ("Setup failed", "Deleted", "Deletion failed"):
            import frappe
            from frappe import _

            frappe.throw(_("Complete Mail account setup or deletion recovery before reactivation"))
        mail.require_account_ready(doc.name)
    drive.set_user_active(doc.name, active=bool(doc.enabled))


def on_security_user_update(doc, method: str | None = None) -> None:
    """Start enrollment grace on promotion/activation and revoke challenges on disable."""
    if doc.name in ("Guest", "Administrator"):
        return
    from suite.suite_core import security

    if not doc.enabled:
        security.revoke_user_challenges(doc.name)
        return
    security.ensure_grace_started(doc.name)


def before_rename(doc, method: str | None, old: str, new: str, merge: bool = False) -> None:
    from suite.suite_core import security

    security.before_user_rename(old, new.strip().lower(), merge=bool(merge))


def after_rename(doc, method: str | None, old: str, new: str, merge: bool = False) -> None:
    from suite.suite_core import security

    security.after_user_rename(old, new)
