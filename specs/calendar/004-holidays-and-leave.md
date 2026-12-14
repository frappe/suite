# Holidays and Leave

Status: accepted

Scope: what Calendar shows from a person's [Frappe account](../suite/002-frappe-account.md):
their holidays and their leave from Frappe HR on that site. Their busy time follows them, as
[Availability](002-availability.md) says.

## What Calendar shows

- Someone who could connect and has not is asked once, when Calendar opens: "Connect your ERPNext
  account. See your holidays and leave in Calendar." with **Connect** and **Not now**, as a
  dialog on the desktop and a sheet on the phone. Any answer — **Connect**, **Not now**, or
  closing it — puts it away for good in that browser; the row in Account → Profile still
  connects.
- Two calendars, **Holidays** and **Leave**, in a group of their own named after the
  site, such as "frappe.io", in the sidebar and in Calendar settings. They are shown to start
  with, and can be hidden like any other.
- **Holidays**: one all-day event a holiday, from the person's holiday list in HR, or their
  company's. Weekly offs are not events: their days are shaded, as holidays are, while Holidays
  shows. Weekly offs that differ from week to week are not shaded.
- **Leave**: one all-day span for each of the person's leave applications, titled with the
  leave type, with "(half day)" for a single half day. Approved leave is drawn as it is; leave
  awaiting approval is tentative, with an "Awaiting approval" badge by its title; rejected and
  cancelled leave is not drawn. Opening one shows its approver and the reason, and its menu opens
  the application in ERPNext.
- Search finds both by title or description; a search by attendee or organizer finds neither.
- A site without HR, or a person who is no employee there, shows nothing, and stays connected.
- They have no reminders and nobody else is on them.
- Nothing can be added to or moved on either. The person's own leave offers what the site lets
  them do to it: an **Approve** button at the foot of its popover while it awaits approval, and
  in its menu **Delete** while it awaits approval or **Cancel leave** once approved. Leave an
  approver marked approved but did not submit still offers Approve and Delete, as HR's form
  does. They are offered on leave awaiting approval and approved leave that ended less than a
  month ago. The site is asked, as the person, when their leave is read, what it lets them do
  to their own applications: once, and once more for each application someone else made for
  them, so a role they hold there shows here and one they lack does not, and the popover opens
  with them in place. Each acts at once on the site as the person, and the leave is read
  afresh. When HR refuses, such as for approving one's own leave, the person sees HR's own words.

## Applying for leave

- Making something new starts with the days. A month grid picks a single day or a range,
  which can cross months, and tabs pick what it is: **Event**, **Time off**, or **Leave
  application**. The last shows only while an ERPNext account is connected. Editing keeps the
  full event form.
- A leave application asks for the leave type, with what is left of it and what is left after
  this leave, a reason, and the leave approver: the one HR names, or another HR allows. A half
  day asks which day it falls on when more than one day is picked. What else is on the picked
  days shows under the month.
- Days count as HR counts them, at once as the days change: holidays and weekly offs are left
  out unless the leave type counts them, and a half day counts as half. HR counts them instead
  when the weekly offs differ from week to week or the days cross into another year.
- When every picked day is already off, the line under the leave type says so, as no leave is
  taken.
- **Submit for approval** is off while the leave takes more than is left, or takes no days. It
  creates an Open leave application on the site for the approver picked, and Calendar draws it at
  once as awaiting approval. When HR refuses, such as for an overlap, the person sees HR's own
  words.
- On the phone it is a sheet as tall as the screen, over the page it was opened from. It slides
  up, and a swipe down closes it while nothing in it has changed. Once something has, the sheet
  holds against a swipe, and Back asks first. It has no ✕ and no title; an existing event keeps
  its ⋯ menu at the top. The tabs come first in the
  form and scroll away with it. The title comes next, then a When card. The card's heading names
  the picked days, and tapping them opens the month in a sheet to change them. The Guests card opens a screen of its own for
  the guest list, and an event's Options card stays open. Back closes the guest screen first,
  then the sheet. Each list of choices opens as a sheet, and the times
  use the phone's own time picker. An alert has no ✕ there: its sheet ends with **Remove alert**.
  A leave application starts with the leave type, where an event has its title.
- A leave application's approver and reason share one card: its heading names the approver, and
  the reason is written under it.
- The title has no label and no box: it is large text that lines up with what is inside the
  cards. It is shaded while the pointer is over it or it is being typed in. The leave type looks
  the same. The description is a card of its own, and time off picks its calendar in an
  Options card.
- On one day, a start set past the end moves the end to an hour after it, and an end set before
  the start moves the start to an hour before it. Otherwise one time does not move the other.

## Freshness

Nothing is copied into this site and no job reads the Frappe site. The calendar asks for the
person's holidays and leave when it loads, and the answer is kept for an hour. A site that
cannot be read just then shows nothing for a few minutes and is then asked again, so Calendar
and booking pages do not wait on it at every look. Calendar asks only once the person has
connected. Connecting again reads the site afresh. A year's days off, which count leave and
shade weekly offs, are worked out when that year is first needed, and kept for a day.

## Out of scope

- Approving or cancelling other people's leave from Calendar.
- Birthdays and work anniversaries, which need everyone's employee records.
- Being told of a change on the Frappe site the moment it happens.
