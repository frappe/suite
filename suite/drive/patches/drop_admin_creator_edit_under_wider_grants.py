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
ORDER BY g.creation
"""


def execute() -> None:
    """Remove the creator Edit rows `grant_admin_creators_edit` added where the admin needed none.

    That patch once looked only at the parent. Where a group or `$GENERAL`
    grant on the node itself gave the admin Edit or Manage, it still added an
    Edit row of their own, and a person's own row decides before a group's on
    the same node, so an admin with Manage there was left at Edit.

    A row goes only when the admin keeps Edit or more without it, so no one
    loses access. Only rows the patch could have written are read: an Edit
    row Administrator created for an admin on a node that admin created.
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
        if _resolve_rows(others, depth, held) >= EDIT:
            frappe.db.delete("Drive Grant", {"name": row.name})
