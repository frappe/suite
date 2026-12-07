"""The raw tables of Sheets' own sync, keyed on the sheet's row in `__sheets_sync_doc` and never on its Drive node."""

import frappe

from suite.content.tables import TABLE_OPTIONS

DOC_TABLE = "__sheets_sync_doc"
CHANGE_TABLE = "__sheets_sync_change"
SESSION_TABLE = "__sheets_sync_session"
LINES_TABLE = "__sheets_sync_lines"
COPY_TABLE = "__sheets_sync_copy"

COLUMNS = {
    DOC_TABLE: """
        `id` varchar(20) NOT NULL,
        `node` varchar(140) NOT NULL,
        `lineage` char(32) NOT NULL,
        `head_rev` bigint unsigned NOT NULL DEFAULT 0,
        `head_chain` binary(32) NOT NULL,
        `last_layout_rev` bigint unsigned NOT NULL DEFAULT 0,
        `trimmed_rev` bigint unsigned NOT NULL DEFAULT 0,
        `epoch` int unsigned NOT NULL DEFAULT 0,
        `apply_version` int unsigned NOT NULL,
        `copy_rev` bigint unsigned NULL,
        `next_browser` int unsigned NOT NULL DEFAULT 1,
        `state` varchar(20) NOT NULL,
        `created` datetime(6) NOT NULL,
        PRIMARY KEY (`id`),
        CONSTRAINT `node` UNIQUE (`node`)
    """,
    CHANGE_TABLE: """
        `doc_id` varchar(20) NOT NULL,
        `rev` bigint unsigned NOT NULL,
        `sid` char(32) NULL,
        `seq` bigint unsigned NULL,
        `user` varchar(140) NOT NULL,
        `created` datetime(6) NOT NULL,
        `chain` binary(32) NOT NULL,
        `labels` json NOT NULL,
        `gz` longblob NOT NULL,
        `agent_via` varchar(20) NULL,
        `agent_name` varchar(140) NULL,
        PRIMARY KEY (`doc_id`, `rev`),
        CONSTRAINT `session_seq` UNIQUE (`doc_id`, `sid`, `seq`)
    """,
    SESSION_TABLE: """
        `doc_id` varchar(20) NOT NULL,
        `sid` char(32) NOT NULL,
        `browser` int unsigned NOT NULL,
        `user` varchar(140) NOT NULL,
        `last_seq` bigint unsigned NOT NULL DEFAULT 0,
        `last_id` bigint unsigned NOT NULL DEFAULT 0,
        `created` datetime(6) NOT NULL,
        PRIMARY KEY (`doc_id`, `sid`),
        CONSTRAINT `browser` UNIQUE (`doc_id`, `browser`)
    """,
    LINES_TABLE: """
        `doc_id` varchar(20) NOT NULL,
        `tab` varchar(40) NOT NULL,
        `name` varchar(140) NOT NULL,
        `alive` tinyint(1) NOT NULL DEFAULT 1,
        `row_runs` json NOT NULL,
        `col_runs` json NOT NULL,
        PRIMARY KEY (`doc_id`, `tab`)
    """,
    COPY_TABLE: """
        `doc_id` varchar(20) NOT NULL,
        `rev` bigint unsigned NOT NULL,
        `chunk` int unsigned NOT NULL,
        `sha256` binary(32) NOT NULL,
        `gz` longblob NOT NULL,
        PRIMARY KEY (`doc_id`, `rev`, `chunk`)
    """,
}
AGENT_COLUMNS = {"agent_via": "varchar(20) NULL", "agent_name": "varchar(140) NULL"}


def ensure_tables() -> None:
    """Create the tables that are missing, and add the agent columns to a change table made before them."""
    for name, columns in COLUMNS.items():
        if frappe.db.db_type == "sqlite":
            columns = columns.replace("datetime(6)", "timestamp")
            options = ""
        else:
            options = TABLE_OPTIONS

        frappe.db.sql_ddl(f"CREATE TABLE IF NOT EXISTS `{name}` ({columns}) {options}")

    for column, definition in AGENT_COLUMNS.items():
        add = f"ALTER TABLE `{CHANGE_TABLE}` ADD COLUMN"
        if frappe.db.db_type != "sqlite":
            frappe.db.sql_ddl(f"{add} IF NOT EXISTS `{column}` {definition}")
        elif column not in frappe.db.get_db_table_columns(CHANGE_TABLE):
            frappe.db.sql_ddl(f"{add} `{column}` {definition}")
