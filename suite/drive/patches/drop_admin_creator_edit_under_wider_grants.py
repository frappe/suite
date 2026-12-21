import frappe

from suite.drive._core.access import _point_state, _resolve_rows
from suite.drive._core.nodes import _node
from suite.drive._core.roles import EDIT
from suite.drive.framework import principals_for
from suite.drive.patches.grant_admin_creators_edit import suite_admins

CREATOR_EDIT_SQL = """
SELECT g.name, g.node, g.principal
FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node AND n.owner = g.principal
WHERE g.principal IN %(admins)s
  AND g.role = %(edit)s
  AND g.owner = 'Administrator'
  AND g.expires_on IS NULL
  AND n.kind <> 'root'
-- A parent before what it holds: removing its row can raise what an item inside would inherit
ORDER BY CHAR_LENGTH(n.path), n.name
"""


def execute() -> None:
    """Remove the creator Edit rows that lower a Suite Admin who holds Manage without them.

    A person's own row decides before a group's or `$GENERAL`'s on the same
    node, and before any row further up. So an Edit row of the admin's own
    leaves them at Edit where a wider grant gives them Manage. The migration
    wrote such rows: Build did, and `grant_admin_creators_edit` once did,
    because it looked only at the parent.

    A row goes only when the admin's role without it is higher than Edit. One
    that repeats an Edit they also hold elsewhere stays: it lowers nothing,
    and it keeps their access if that other grant is taken away. Only rows
    the migration could have written are read: an Edit row Administrator
    created for an admin on a node that admin created.
    """
    admins = suite_admins()
    if not admins:
        return
    principals = {}
    for row in frappe.db.sql(CREATOR_EDIT_SQL, {"admins": admins, "edit": EDIT}, as_dict=True):
        if row.principal not in principals:
            principals[row.principal] = principals_for(row.principal)
        held = principals[row.principal]
        _role, rows, depth, _tickets = _point_state(_node(row.node), held)
        others = [r for r in rows if not (r.node == row.node and r.principal == row.principal)]
        if _resolve_rows(others, depth, held) > EDIT:
            frappe.db.delete("Drive Grant", {"name": row.name})
