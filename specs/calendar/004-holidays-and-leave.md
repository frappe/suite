# Holidays and Leave

Status: accepted

Scope: what Calendar shows from a person's [Frappe account](../suite/002-frappe-account.md):
their holidays and their leave from Frappe HR on that site. Their busy time follows them, as
[Availability](002-availability.md) says.

## What Calendar shows

- Two read-only calendars, **Holidays** and **Leave**, in a group of their own named after the
  site, such as "frappe.io", in the sidebar and in Calendar settings. They are shown to start
  with, and can be hidden like any other.
- **Holidays**: one all-day event a holiday, from the person's holiday list in HR, or their
  company's, without weekly offs.
- **Leave**: one all-day span for each of the person's leave applications, titled with the
  leave type, with "(half day)" for a single half day. Approved leave is drawn as it is; leave
  awaiting approval is tentative and says "Awaiting approval"; rejected and cancelled leave is
  not drawn. Opening one shows the reason and a link to the application in Frappe.
- Search finds both by title or description; a search by attendee or organizer finds neither.
- A site without HR, or a person who is no employee there, shows nothing, and stays connected.
- They have no reminders and nobody else is on them.

## Freshness

Nothing is copied into this site and no job reads the Frappe site. The calendar asks for the
person's holidays and leave when it loads, and the answer is kept for an hour. A site that
cannot be read just then shows nothing and is asked again next time. Connecting again reads
the site afresh.

## Out of scope

- Applying for or approving leave from Calendar.
- Birthdays and work anniversaries, which need everyone's employee records.
- Being told of a change on the Frappe site the moment it happens.
