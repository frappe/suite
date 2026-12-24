"""Which system keeps a sheet's edits: the shared content log ("old"), for a sheet that never moved, or Sheets' own sync
("new"), where every new sheet starts."""

from typing import Literal

from suite.sheets.sync import rows


def system_of(node: str) -> Literal["old", "new"]:
    """Read which system `node` is on; "old" where the tables are missing."""
    return "new" if rows.find_doc(node) else "old"
