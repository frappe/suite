import click
import frappe

MOVED_DOCTYPES = (
    "Mail Cluster",
    "Mail Cluster Store",
    "Mail Cluster Store HTTP Auth",
    "Mail Server",
    "Server Deployment",
    "Server Deployment Service",
    "Server Job",
    "Server Job Command",
    "Server Ansible Play",
    "Server Ansible Play Variable",
    "Server Ansible Play Task",
    "DNS Record",
)

DATA_DOCTYPES = ("Mail Cluster", "Mail Server", "DNS Record")


def execute() -> None:
    """Removes the mail server deployment DocTypes, which Suite no longer ships.

    With Suite Cloud installed its own sync has already retagged them, so there is nothing to do.
    Otherwise the DocType records go, so nothing resolves to controllers Suite no longer ships.
    When there is deployment data, all the tables stay, because clusters carry the SSH keys that
    reach the servers. Otherwise they are dropped. Suite Cloud and Mailroom cannot manage this data,
    but have DocTypes with some of the same names, so installing one would reuse those tables.
    """

    if "suite_cloud" in frappe.get_installed_apps():
        return

    keep_tables = has_deployment_data()

    for doctype in MOVED_DOCTYPES:
        frappe.delete_doc(
            "DocType",
            doctype,
            force=True,
            ignore_permissions=True,
            ignore_missing=True,
            delete_permanently=True,
        )
        if not keep_tables:
            drop_table(doctype)

    if keep_tables:
        click.secho(
            "Mail server deployment data (clusters, servers, DNS records) was kept in the database. "
            "Suite Cloud and Mailroom cannot manage it. Do not install them on this site, because they "
            "would reuse some of its tables. Back up the database and the site's encryption_key.",
            fg="yellow",
        )


def has_deployment_data() -> bool:
    return any(frappe.db.table_exists(doctype) and has_rows(doctype) for doctype in DATA_DOCTYPES)


def has_rows(doctype: str) -> bool:
    table = frappe.qb.DocType(doctype)
    return bool(frappe.qb.from_(table).select(table.name).limit(1).run())


def drop_table(doctype: str) -> None:
    frappe.db.sql_ddl(frappe.qb.drop_table(frappe.qb.DocType(doctype)).if_exists().get_sql())
