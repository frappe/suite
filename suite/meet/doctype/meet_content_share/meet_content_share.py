# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class MeetContentShare(Document):
    """One Drive document presented to a Meet Room's call; `suite.meet.content_share` owns its rows."""
