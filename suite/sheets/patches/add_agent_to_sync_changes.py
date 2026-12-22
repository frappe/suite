from suite.sheets.sync.tables import ensure_tables

ONLINE = True


def execute() -> None:
    """Add the agent columns to the saved changes of a site that has Sheets' new sync."""
    ensure_tables()
