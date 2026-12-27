from . import __version__ as app_version

app_name = "suite"
app_title = "Frappe Suite"
app_publisher = "Frappe"
app_description = "Frappe Suite"
app_email = "developers@frappe.io"
app_license = "agpl-3.0"

before_tests = "suite.tests.node_pool.install"

add_to_apps_screen = [
    {
        "name": "suite",
        "logo": "/assets/suite/frontend/logo.svg",
        "title": "Frappe Suite",
        "route": "/suite",
    },
]

app_include_js = ["ff_integration.bundle.js"]

email_css = ["/assets/suite/mail/css/email.css"]

website_route_rules = [
    {"from_route": "/login", "to_route": "suite"},
    {"from_route": "/suite/<path:app_path>", "to_route": "suite"},
    {"from_route": "/home", "to_route": "suite"},
    {"from_route": "/d/<path:app_path>", "to_route": "suite"},
    {"from_route": "/drive", "to_route": "suite"},
    {"from_route": "/l/<token>", "to_route": "drive_link"},
    {"from_route": "/drive/l/<token>", "to_route": "drive_link"},
    {"from_route": "/drive/<path:app_path>", "to_route": "suite"},
    {"from_route": "/slides", "to_route": "suite"},
    {"from_route": "/slides/<path:app_path>", "to_route": "suite"},
    {"from_route": "/sheets", "to_route": "suite"},
    {"from_route": "/sheets/<path:app_path>", "to_route": "suite"},
    {"from_route": "/writer", "to_route": "suite"},
    {"from_route": "/writer/<path:app_path>", "to_route": "suite"},
    {"from_route": "/mail", "to_route": "suite"},
    {"from_route": "/mail/<path:app_path>", "to_route": "suite"},
    {"from_route": "/meet", "to_route": "suite"},
    {"from_route": "/meet/<path:app_path>", "to_route": "suite"},
    {"from_route": "/calendar", "to_route": "suite"},
    {"from_route": "/calendar/<path:app_path>", "to_route": "suite"},
    {"from_route": "/contacts", "to_route": "suite"},
    {"from_route": "/contacts/<path:app_path>", "to_route": "suite"},
    {"from_route": "/people", "to_route": "suite"},
    {"from_route": "/people/<path:app_path>", "to_route": "suite"},
    {"from_route": "/admin", "to_route": "suite"},
    {"from_route": "/admin/<path:app_path>", "to_route": "suite"},
    {"from_route": "/notifications", "to_route": "suite"},
    {"from_route": "/join", "to_route": "suite"},
    {"from_route": "/join/<path:app_path>", "to_route": "suite"},
    {"from_route": "/book/<slug>", "to_route": "suite"},
    {"from_route": "/book/<slug>/<token>", "to_route": "suite"},
]

home_page = "suite"

website_redirects = [
    {
        "source": "/auth/validate",
        "target": "/api/method/suite.mail.api.auth.validate",
        "redirect_http_status": 307,
    },
    {
        "source": "/outbound/upload",
        "target": "/api/method/suite.mail.api.outbound.upload_attachment",
        "redirect_http_status": 307,
    },
    {
        "source": "/outbound/send",
        "target": "/api/method/suite.mail.api.outbound.send",
        "redirect_http_status": 307,
    },
    {
        "source": "/outbound/send-raw",
        "target": "/api/method/suite.mail.api.outbound.send_raw",
        "redirect_http_status": 307,
    },
    {
        "source": "/inbound/blob",
        "target": "/api/method/suite.mail.api.inbound.fetch_blob",
        "redirect_http_status": 307,
    },
    {
        "source": "/inbound/pull",
        "target": "/api/method/suite.mail.api.inbound.pull",
        "redirect_http_status": 307,
    },
    {
        "source": "/inbound/pull-raw",
        "target": "/api/method/suite.mail.api.inbound.pull_raw",
        "redirect_http_status": 307,
    },
    {
        "source": "/spamd/scan",
        "target": "/api/method/suite.mail.api.spamd.scan",
        "redirect_http_status": 307,
    },
    {
        "source": "/spamd/score",
        "target": "/api/method/suite.mail.api.spamd.get_spam_score",
        "redirect_http_status": 307,
    },
]

drive_content_types = [
    "suite.writer.drive.SPEC",
    "suite.slides.drive.SPEC",
    "suite.sheets.drive.SPEC",
    "suite.draw.drive.SPEC",
]

suite_content_editors = [
    "suite.writer.content.EDITOR",
    "suite.sheets.content.EDITOR",
    "suite.slides.content.EDITOR",
    "suite.draw.content.EDITOR",
]

permission_query_conditions = {
    "Drawing": "suite.drive.framework.doc_query_conditions",
    "Drive Settings": "suite.drive.framework.own_row_query_conditions",
    "Drive Favourite": "suite.drive.framework.own_row_query_conditions",
    "Drive Recent": "suite.drive.framework.own_row_query_conditions",
    "Presentation": "suite.drive.framework.doc_query_conditions",
    "Slide": "suite.drive.framework.satellite_query_conditions",
    "Writer Document": "suite.drive.framework.doc_query_conditions",
    "Sheet": "suite.drive.framework.doc_query_conditions",
    "Meet Room": "suite.meet.doctype.meet_room.meet_room.get_permission_query_conditions",
    "Meet Recording": "suite.meet.doctype.meet_recording.meet_recording.get_permission_query_conditions",
    "JMAP Account": "suite.mail.doctype.jmap_account.jmap_account.get_permission_query_condition",
    "Mail Sync History": "suite.mail.doctype.mail_sync_history.mail_sync_history.get_permission_query_condition",
    "Mailbox Settings": "suite.mail.doctype.mailbox_settings.mailbox_settings.get_permission_query_condition",
    "Screened Email Address": "suite.mail.doctype.screened_email_address.screened_email_address.get_permission_query_condition",
    "Vacation Response": "suite.mail.doctype.vacation_response.vacation_response.get_permission_query_condition",
    "Booking Page": "suite.calendar.doctype.booking_page.booking_page.get_permission_query_conditions",
    "Mail Exchange": "suite.utils.permissions.hide_higher_ranked_users",
    "Contacts Exchange": "suite.utils.permissions.hide_higher_ranked_users",
    "Calendar Exchange": "suite.utils.permissions.hide_higher_ranked_users",
    "Mail Signature": "suite.utils.permissions.hide_higher_ranked_users",
    "User Settings": "suite.utils.permissions.hide_user_settings_records",
    "User Account": "suite.utils.permissions.hide_higher_ranked_users",
}

has_permission = {
    "Drawing": "suite.drive.framework.doc_has_permission",
    "Drive Settings": "suite.drive.framework.own_row_has_permission",
    "Drive Favourite": "suite.drive.framework.own_row_has_permission",
    "Drive Recent": "suite.drive.framework.own_row_has_permission",
    "Presentation": "suite.drive.framework.doc_has_permission",
    "Slide": "suite.drive.framework.satellite_has_permission",
    "Writer Document": "suite.drive.framework.doc_has_permission",
    "Sheet": "suite.drive.framework.doc_has_permission",
    "Meet Room": "suite.meet.doctype.meet_room.meet_room.has_permission",
    "Meet Recording": "suite.meet.doctype.meet_recording.meet_recording.has_permission",
    "JMAP Account": "suite.mail.doctype.jmap_account.jmap_account.has_permission",
    "Address Book": "suite.mail.doctype.address_book.address_book.has_permission",
    "Booking Page": "suite.calendar.doctype.booking_page.booking_page.has_permission",
    "Calendar": "suite.calendar.doctype.calendar.calendar.has_permission",
    "Calendar Event": "suite.calendar.doctype.calendar_event.calendar_event.has_permission",
    "Contact Card": "suite.mail.doctype.contact_card.contact_card.has_permission",
    "Event Notification": "suite.calendar.doctype.event_notification.event_notification.has_permission",
    "Identity": "suite.mail.doctype.identity.identity.has_permission",
    "Mail Sync History": "suite.mail.doctype.mail_sync_history.mail_sync_history.has_permission",
    "Mailbox": "suite.mail.doctype.mailbox.mailbox.has_permission",
    "Mailbox Settings": "suite.mail.doctype.mailbox_settings.mailbox_settings.has_permission",
    "Participant Identity": "suite.mail.doctype.participant_identity.participant_identity.has_permission",
    "Provider Import": "suite.mail.doctype.provider_import.provider_import.has_permission",
    "Push Subscription": "suite.mail.doctype.push_subscription.push_subscription.has_permission",
    "Quota": "suite.mail.doctype.quota.quota.has_permission",
    "Screened Email Address": "suite.mail.doctype.screened_email_address.screened_email_address.has_permission",
    "Sieve Script": "suite.mail.doctype.sieve_script.sieve_script.has_permission",
    "Vacation Response": "suite.mail.doctype.vacation_response.vacation_response.has_permission",
    "Mail Exchange": "suite.utils.permissions.refuse_higher_ranked_user",
    "Contacts Exchange": "suite.utils.permissions.refuse_higher_ranked_user",
    "Calendar Exchange": "suite.utils.permissions.refuse_higher_ranked_user",
    "Mail Signature": "suite.utils.permissions.refuse_higher_ranked_user",
    "User Settings": "suite.utils.permissions.refuse_user_settings_access",
    "User Account": "suite.utils.permissions.refuse_higher_ranked_user",
}

override_whitelisted_methods = {
    "frappe.www.login.login_via_key": "suite.composition.access.login_via_key",
    "frappe.www.login.send_login_link": "suite.composition.access.send_login_link",
    "frappe.core.doctype.user.user.update_password": "suite.mail.events.update_password",
    "frappe.client.get_password": "suite.mail.framework.get_password",
    "mail.api.auth.validate": "suite.mail.api.auth.validate",
    "mail.api.outbound.upload_attachment": "suite.mail.api.outbound.upload_attachment",
    "mail.api.outbound.send": "suite.mail.api.outbound.send",
    "mail.api.outbound.send_raw": "suite.mail.api.outbound.send_raw",
    "mail.api.inbound.fetch_blob": "suite.mail.api.inbound.fetch_blob",
    "mail.api.inbound.pull": "suite.mail.api.inbound.pull",
    "mail.api.inbound.pull_raw": "suite.mail.api.inbound.pull_raw",
    "mail.api.spamd.scan": "suite.mail.api.spamd.scan",
    "mail.api.spamd.get_spam_score": "suite.mail.api.spamd.get_spam_score",
    "writer.api.embed.get": "suite.writer.api.embed.get",
}

doc_events = {
    "DocShare": {
        "validate": ["suite.drive.framework.refuse_governed_share"],
    },
    "User": {
        "before_save": ["suite.composition.users.before_save"],
        "before_insert": [
            "suite.utils.user.assign_suite_role",
            "suite.composition.users.before_insert",
        ],
        "after_insert": [
            "suite.composition.users.after_insert",
        ],
        "on_update": [
            "suite.composition.users.on_security_user_update",
            "suite.mail.events.delete_push_subscriptions_on_disable",
            "suite.mail.events.clear_sessions_on_disable",
            "suite.mail.events.apply_disabled_account_role",
            "suite.mail.events.remove_disabled_account_role",
            "suite.mail.email_suggestions.clear_directory_addresses",
            "suite.mail.events.sync_identity_names",
        ],
        "on_trash": [
            "suite.composition.users.on_trash",
            "suite.mail.email_suggestions.clear_directory_addresses",
        ],
        "before_rename": ["suite.composition.users.before_rename"],
        "after_rename": [
            "suite.composition.users.after_rename",
            "suite.mail.email_suggestions.clear_directory_addresses",
        ],
    },
    "Activity Log": {
        "after_insert": ["suite.suite_core.ended_sessions.after_activity_logged"],
    },
    "Suite Settings": {
        "validate": ["suite.mail.signup.validate_settings"],
        "on_update": ["suite.drive.framework.on_suite_settings_update"],
    },
    "JMAP Account": {
        "on_update": ["suite.mail.email_suggestions.clear_directory_addresses"],
        "on_trash": ["suite.mail.email_suggestions.clear_directory_addresses"],
    },
}

user_invitation = {
    "allowed_roles": {
        "Suite Admin": ["Suite User", "Suite Guest"],
        "System Manager": ["Suite User", "Suite Guest"],
    },
    "extra_invite_params": ["suite_drive_bytes"],
    "after_accept": ["suite.composition.guests.after_accept"],
}

suite_email_provider = "suite.mail"
suite_storage_measure = "suite.mail.refresh_storage"
suite_cloud_credentials_validated = [
    "suite.meet.flock.on_credentials_validated",
    "suite.suite_core.inference.on_credentials_validated",
]

setup_wizard_url = "/suite/setup"

email_as_user_id_in_tests = True

on_login = [
    "suite.composition.access.on_login",
    "suite.mail.doctype.push_subscription.push_subscription.on_login",
]
on_social_login = ["suite.composition.access.on_social_login"]
on_session_creation = ["suite.composition.access.on_session_creation"]
auth_hooks = ["suite.composition.access.authenticated_request"]
before_login = ["suite.composition.access.before_login"]

scheduler_events = {
    "daily": [
        "suite.meet.api.recordings.delete_leftovers",
        "suite.drive.jobs.recompute_root_usage",
        "suite.drive.jobs.purge_trashed_nodes",
        "suite.drive.jobs.thin_versions",
        "suite.drive.jobs.sweep_missing_previews",
        "suite.drive.jobs.sweep_unused_document_media",
        "suite.mail.doctype.jmap_account.jmap_account.delete_orphaned_jmap_accounts",
        "suite.mail.store.quota.enforce_message_cache_quotas",
        "suite.mail.doctype.mail_exchange.mail_exchange.clean_mail_export_directories",
        "suite.mail.api.outbound.clean_abandoned_chunked_uploads",
        "suite.mail.doctype.push_subscription.push_subscription.renew_expiring_push_subscriptions",
        "suite.mail.doctype.contacts_exchange.contacts_exchange.clean_contacts_export_directories",
        "suite.calendar.doctype.calendar_exchange.calendar_exchange.clean_calendar_export_directories",
    ],
    "daily_long": [
        "suite.mail.reminders.return_unheld",
        "suite.sheets.sync.copy_jobs.trim_old_changes",
    ],
    "hourly_long": [
        "suite.mail.provider_import.expire",
    ],
    "hourly": [
        "suite.content.jobs.trim_logs",
        "suite.composition.admin_jobs.refresh_storage",
        "suite.drive.webdav.locks.purge_expired_locks",
        "suite.drive.jobs.purge_expired_downloads",
        "suite.mail.doctype.mail_exchange.mail_exchange.retry_stuck_mail_exchanges",
        "suite.calendar.doctype.calendar_exchange.calendar_exchange.retry_stuck_calendar_exchanges",
        "suite.mail.doctype.contacts_exchange.contacts_exchange.retry_stuck_contacts_exchanges",
        "suite.sheets.sync.converts.retry_left",
    ],
    "all": [
        "suite.content.jobs.sweep",
        "suite.content.jobs.queue_conversion",
        "suite.sheets.sync.places.queue_waiting",
        "suite.sheets.sync.imports.queue_interrupted",
    ],
    "cron": {
        "* * * * *": [
            "suite.mail.reminders.run_due",
            "suite.meet.content_share.end_lapsed",
            "suite.sheets.sync.copy_jobs.request_due_copies",
            "suite.sheets.sync.followups.take_owed_versions",
        ],
        "*/5 * * * *": [
            "suite.mail.doctype.mail_queue.mail_queue.enqueue_process_pending_emails",
            "suite.mail.provider_import.retry",
            "suite.meet.media_recording.retry_queued_deliveries",
            "suite.meet.summary.retry_queued_summaries",
        ],
    },
}

before_install = "suite.composition.lifecycle.before_install"
after_install = "suite.composition.lifecycle.after_install"
after_sync = "suite.composition.lifecycle.after_sync"
before_migrate = "suite.composition.lifecycle.before_migrate"
after_migrate = "suite.composition.lifecycle.after_migrate"
after_app_install = "suite.composition.lifecycle.after_app_install"

after_request = [
    "suite.suite_core.file_redirects.make_file_redirects_private",
    "suite.mail.framework.close_mail_clients",
    "suite.composition.security_headers.apply_security_headers",
    "suite.composition.unchanged_answers.answer_unchanged",
    "suite.suite_core.build.after_request",
]
after_job = "suite.mail.framework.close_mail_clients"
before_job = "suite.suite_core.build.tag_error_reports"

before_request = [
    "suite.suite_core.build.tag_error_reports",
    "suite.content.load",
    "suite.drive.webdav.dispatch.handle_before_request",
    "suite.composition.http.handle_before_request",
    "suite.drive.framework.isolate_drive_writes",
    "suite.composition.redirects.handle_before_request",
]

streaming_request_paths = ["/dav/", "/api/suite/drive/uploads/", "/api/suite/mail/provider-imports/uploads/"]

fixtures = [
    {"dt": "Role", "filters": [["role_name", "like", "Drive %"]]},
    {"dt": "Role", "filters": [["role_name", "like", "Meet %"]]},
    {"dt": "Role", "filters": [["role_name", "like", "Suite %"]]},
]

ignore_links_on_delete = [
    "Drive Settings",
    "Drive Favourite",
    "Drive Recent",
    "Drive Notification",
    "Drive DAV Property",
    "Drive DAV Lock",
    "Drive Root",
    "Drive Activity",
    "Drive Node Version",
    "Drive Comment",
    "Drive Comment Thread",
    "Drive Recent",
    "Drive Download",
    "Drive Storage Reservation",
    "Mail Account Request",
    "JMAP Account",
    "User Account",
    "Screened Email Address",
    "Mail Exchange",
    "Mail Queue",
    "Mail Signature",
    "Mail Sync History",
    "Mailbox Settings",
    "User Settings",
    "Suite Security Credential",
    "Suite Security Factor",
]

default_log_clearing_doctypes = {"Mail Queue": 3, "Spam Check Log": 7}

export_python_type_annotations = True
require_type_annotated_api_methods = True

ALLOWED_PATHS = [
    "/api/method/create-site-migration",
    "/api/method/find-my-sites",
    "/api/method/frappe.realtime.get_user_info",
    "/api/method/frappe.realtime.can_subscribe_doc",
    "/api/method/frappe.realtime.can_subscribe_doctype",
    "/api/method/frappe.realtime.has_permission",
    "/api/method/frappe.www.login.login_via_frappe",
    "/api/method/frappe.www.login.login_via_key",
    "/api/method/frappe.integrations.oauth2.authorize",
    "/api/method/frappe.integrations.oauth2.approve",
    "/api/method/frappe.integrations.oauth2.get_token",
    "/api/method/frappe.integrations.oauth2.openid_profile",
    "/api/method/frappe.website.doctype.web_page_view.web_page_view.make_view_log",
    "/api/method/ping",
    "/api/method/login",
    "/api/method/logout",
    "/api/method/upload_file",
    "/api/method/frappe.search.web_search",
    "/api/method/frappe.email.queue.unsubscribe",
    "/api/method/frappe.website.doctype.web_form.web_form.accept",
    "/api/method/frappe.core.doctype.user.user.test_password_strength",
    "/api/method/frappe.core.doctype.user.user.update_password",
    "/api/v2/method/suite.api.account.get_logged_in_user",
    "/api/v2/method/suite.calendar.api.get_calendar_events",
    "/dav",
    "/api/suite/account",
    "/api/suite/site",
    "/api/suite/workspace",
    "/api/suite/users",
    "/api/suite/invitations",
]

ALLOWED_WILDCARD_PATHS = [
    "/api/method/frappe.integrations.oauth2_logins.",
    "/api/method/suite.mail.api.",
    "/api/method/mail.api.",
    "/api/method/suite.calendar.api.",
    "/api/v2/method/suite.meet.api.meeting.",
    "/api/v2/method/suite.meet.api.schedule.",
    "/api/v2/method/suite.meet.api.test_helpers.",
    "/api/v2/document/Meet%20Room/",
    "/api/suite/drive/",
    "/api/suite/mail/",
    "/api/suite/calendar/",
    "/api/suite/meet/",
    "/api/suite/writer/",
    "/api/method/suite.writer.api.",
    "/api/method/writer.api.",
    "/api/suite/slides/",
    "/api/method/suite.slides.api.",
    "/api/suite/sheets/",
    "/api/method/suite.sheets.api.",
    "/api/suite/security/",
    "/dav/",
]

DENIED_PATHS = []

DENIED_WILDCARD_PATHS = [
    "/api/",
]
