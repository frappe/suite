// Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
// For license information, please see license.txt

frappe.ui.form.on('Mail Provider Import', {
	refresh(frm) {
		if (!['Queued', 'In Progress'].includes(frm.doc.status)) return

		const done = frm.doc.stage === 'Copying' ? frm.doc.messages_written : frm.doc.messages_read
		const message = frm.doc.messages_found
			? __('{0}: {1} of {2} messages', [__(frm.doc.stage), done, frm.doc.messages_found])
			: __(frm.doc.stage || frm.doc.status)
		frm.dashboard.show_progress(__('Progress'), frm.doc.progress, message)
	},
})
