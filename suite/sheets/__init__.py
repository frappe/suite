"""What other Suite modules may ask of Sheets."""

from frappe import _


def fill_new_sheet(node: str, rows: list[list[str | None]], number_formats: dict[str, str]) -> None:
    """Write the first cells of a sheet that was just created, once this transaction commits.

    `rows` are the cell inputs row by row, as a person types them: a formula
    keeps its leading `=`. `number_formats` maps a cell such as `B3` to an
    engine format such as `number`. The sheet waits for them until a
    background calculation types them in, a few seconds later.
    """
    from suite.drive import DriveNotFound
    from suite.sheets.drive import docname_for_node, require_sheet, typed_workbook
    from suite.sheets.sync import imports

    docname = docname_for_node(node)
    if not docname:
        raise DriveNotFound(_("That sheet was not found"))
    require_sheet(docname, write=True)
    imports.wait(node, typed_workbook(rows, number_formats))
