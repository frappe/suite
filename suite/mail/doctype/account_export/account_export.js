// Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
// For license information, please see license.txt

frappe.ui.form.on('Account Export', {
	refresh(frm) {
		if (frm.is_new() || !frappe.user.has_role(['System Manager', 'Administrator'])) return
		if (['Queued', 'In Progress'].includes(frm.doc.status))
			frm.add_custom_button(__('Cancel'), () =>
				frappe.confirm(__('Cancel this export? What was read so far is thrown away.'), () =>
					frm.call('cancel_export').then(() => frm.reload_doc()),
				),
			)
		if (frm.doc.status === 'Completed' && frm.doc.expires_at > frappe.datetime.now_datetime())
			frm.add_custom_button(__('Download'), () =>
				window.open(
					'/api/method/suite.mail.doctype.account_export.account_export.download?name=' +
						encodeURIComponent(frm.doc.name),
				),
			)
		if (frm.doc.status === 'Failed')
			frm.add_custom_button(__('Retry'), () =>
				frappe.confirm(__('Try this export again now, whatever its retries?'), () =>
					frm.call('retry_export').then(() => frm.reload_doc()),
				),
			)
	},
})
