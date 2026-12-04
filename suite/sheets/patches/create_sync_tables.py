from suite.sheets.sync.tables import ensure_tables


def execute() -> None:
    """Make the tables of Sheets' new sync on a site installed before them."""
    ensure_tables()
