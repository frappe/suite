import frappe


def execute() -> None:
    """Every room of a connected site runs on Flock, so Meet Settings no longer lists rooms."""
    frappe.delete_doc_if_exists("DocType", "Meet Flock Room")
    frappe.db.sql_ddl("DROP TABLE IF EXISTS `tabMeet Flock Room`")
