# Availability

Status: accepted

Scope: what the event form, and an invitation waiting for an answer, tell their reader about time
that is already taken: their own, and that of the people they invite.

## Your own conflicts

The event form, on the desktop and on the phone, says under the time when the writer is already
busy then: "Overlaps Standup, 14:30–15:30", and "and 2 more" past the first. Time off is said
apart, first and with the time-off icon, as the writer being away rather than booked: "You're
off on this day" for a day off, "You're off 1:00 PM – 3:00 PM" for part of one. Then the
writer's own holidays and leave from their [Frappe account](../suite/002-frappe-account.md),
with the same mark: "You're off for Gandhi Jayanti", "You're on Privilege Leave", and "You're on
Casual Leave, awaiting approval" while it waits. The note changes as the time changes and never
stops a save. Moving an event by dragging it says nothing.

An invitation that waits for the reader's answer says the same, above **Going?**, for the time
of the occurrence it shows, so they know before they say yes.

An event makes the writer busy when all of these hold:

- It is on one of the calendars of the account the form writes to. A calendar someone else
  shared with the writer is theirs, not the writer's, and the calendars this site keeps
  (holidays, birthdays) are free time.
- It is not cancelled, and the writer has not declined it.
- Its Availability is Busy. An event that does not say counts as busy, as JMAP reads it.
- Its calendar counts toward availability. A calendar set to count none of its events
  counts none; one set to count only what its owner attends counts the events the writer
  is on, organizer or participant, and those with nobody on them.
- It is not the event being edited or answered, nor another occurrence of it.

Times overlap when one starts before the other ends. Two events that touch, one ending at
10:00 and the next starting then, do not. An all-day event runs from the start of its first
day to the start of the day after its last, in the writer's zone.

A repeating event is checked at the occurrence the form shows, not at every one.

**A new all-day event starts as Free.** A day at a conference or a public holiday is marked
on the calendar without taking the day; a day off is set to Busy. A new timed event starts
as Busy, and switching all-day on and off moves it between the two until the writer picks
one. An event already saved keeps what it has.

## Who is invited

In the event form, each person invited who has a personal account on this site is marked
**Busy** when their own events make them busy at the event's time, by the rules above, read on
the server from their own calendars, as the account's owner, as a booking page reads its host's.
A team address, or someone the account is only shared with, is never what is read. The server
answers for whole 15-minute slots: the time asked is widened out to the quarter hours around it.
A person whose time then falls on a holiday, on their leave or on whole-day time off is marked
**Away** instead. On the phone the Participants row says how many are away and how many busy ("1
away, 2 busy"). Only busy, away or neither leaves the server, never what the person is doing or
why they are away. The event being edited does not count, though each invitee holds a copy of
it. Nobody is ever marked free: someone without an account here, someone whose calendar cannot
be read just then, or past 20 people or 14 days, is just not marked. The answer waits until the
time and the people stop changing. Each person may look up 30 times a minute.

Everyone on the site can see this of everyone else, as in other company calendars. Asked again
and again for different times, it shows a colleague's busy blocks to the quarter hour, not only
a single yes or no. A calendar set to count nothing toward availability is left out here too.

## Time off

**Time off** is a small form of its own, laid out like the event form but shorter: a title (it
starts as "Time off", selected so typing replaces it, and blank means the same), the date and
time card with **All day**, the first and last day and, when All day is off, a start and end
time, **Repeat** (the same repeat settings as an event, for a regular afternoon off), and the
calendar it goes on (the default calendar to start, and asked only when there is more than
one). It starts on the day in view. Saving makes an ordinary event: Busy, with no reminder and
no mail to anyone, tagged as time off (the event's `time-off` keyword, which other clients
keep). Because it is a Busy event, everything that reads busy time follows it: the conflict
note above, [booking pages](003-booking-pages.md), other mail clients and anyone the calendar
is shared with. Editing repeating time off changes the whole series: the form opens with the
series' days and times even from an occurrence moved on its own, and Save waits for a change. On
the desktop the room beside the month says in a line what time off does: people who invite you see
you aren't free, your booking pages skip it (said only when a booking page is on), and nobody is
sent anything. The phone's sheet leaves it out.
Moving one occurrence "and following" keeps the tag on the rest.

Time off is drawn as a flat grey pill with the time-off icon and muted text, and its calendar's
colour only in the bar every event has, in every view, Agenda included. The time your own time
off covers is lined (not a colleague's on a shared calendar, nor cancelled time off): in the week
and day views the whole column for a day off, and in the month view the whole day. Time off of a
day or more sits in the all-day row, so where it starts or ends partway through a day, its hours
on that day are lined too. Time off shorter than a day is not lined, since its pill already covers
its hours. The lines stay put as the view scrolls, so they run on unbroken from the all-day row
into the hours. Time off is not listed under Upcoming events.

Opened in Calendar, time off has the time-off icon beside its title. It shows its days or times,
and for whole days when the person is back ("Back on Mon, 7 Dec", the first weekday after it)
and how many weekdays it takes. Its calendar's dot and name are the last row, as on any event.
It shows no busy status, visibility, organizer or people. Its ⋯ menu has **Edit**, which opens the same
small form, and **Delete**. A change from another client keeps the tag.

It is reached from **Create**, the button in the header on the desktop and the round button on
the phone: Create opens the new form on its Event tab, and the **Time off** tab is beside it. The
command palette opens it directly. Tapping or dragging on the grid, and E, still start an event.

Invitations that fall in time off are not declined on their own; that comes later.

## Holidays and leave

Someone who has connected their [Frappe account](../suite/002-frappe-account.md) is away all
day, on their own days, on each of their holidays and on their leave, leave awaiting approval
included: marked **Away** when someone invites them then, and never offered on their booking
pages, read with that person's own sign-in.

All three carry time off's palm, and the colour tells them apart: time off as above; a holiday
in its calendar's green; leave in its calendar's amber, outlined with dashes while it awaits
approval. The days of a holiday and of approved leave are lined as a day off is.

## Out of scope

- Whether people outside this site are free.
- Suggesting a time that suits everyone.
- Booking pages.
