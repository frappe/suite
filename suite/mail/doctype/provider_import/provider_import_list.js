// Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
// For license information, please see license.txt

frappe.listview_settings['Provider Import'] = {
	get_indicator: (doc) => {
		const status_colors = {
			Queued: 'blue',
			'In Progress': 'orange',
			Completed: 'green',
			Failed: 'red',
			Cancelled: 'gray',
		}
		return [__(doc.status), status_colors[doc.status] || 'gray', 'status,=,' + doc.status]
	},
}
