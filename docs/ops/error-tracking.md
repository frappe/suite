# Error tracking

Use two Sentry projects so ownership, alerting, and releases stay independent:

- Frontend: set `SUITE_FRONTEND_SENTRY_DSN` in the Frappe web process environment.
- Backend: set `FRAPPE_SENTRY_DSN` in the Frappe web and worker process environments.

Enable telemetry in System Settings to permit frontend and backend reporting. Frappe Framework covers Suite requests, background workers, Desk, and errors passed to `frappe.log_error()`. The Suite browser application reads its own DSN at runtime.

The frontend release is the installed Suite version. Frappe supplies its own backend release metadata.
