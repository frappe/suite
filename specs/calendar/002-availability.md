# Availability

Status: accepted

Scope: what the event form tells its writer about their own time that is already taken.

## Your own conflicts

The event form, on the desktop and on the phone, says under the time when the writer is
already busy then: "Overlaps Standup, 14:30–15:30", and "and 2 more" past the first. The note
changes as the time changes and never stops a save. Moving an event by dragging it says
nothing.

An event makes the writer busy when all of these hold:

- It is on one of the calendars of the account the form writes to. A calendar someone else
  shared with the writer is theirs, not the writer's, and the calendars this site keeps
  (holidays, birthdays) are free time.
- It is not cancelled, and the writer has not declined it.
- Its Availability is Busy. An event that does not say counts as busy, as JMAP reads it.
- Its calendar counts toward availability. A calendar set to count none of its events
  counts none; one set to count only what its owner attends counts the events the writer
  is on, organizer or participant, and those with nobody on them.
- It is not the event being edited, nor another occurrence of it.

Times overlap when one starts before the other ends. Two events that touch, one ending at
10:00 and the next starting then, do not. An all-day event runs from the start of its first
day to the start of the day after its last, in the writer's zone.

A repeating event is checked at the occurrence the form shows, not at every one.

**A new all-day event starts as Free.** A day at a conference or a public holiday is marked
on the calendar without taking the day; a day off is set to Busy. A new timed event starts
as Busy, and switching all-day on and off moves it between the two until the writer picks
one. An event already saved keeps what it has.

## Time off

**Time off** is a small form of its own, not the event form: a first and last day, an **All
day** switch that, when off, adds a start and end time, and the calendar it goes on (the
default calendar to start, and asked only when there is more than one). It does not repeat:
time off every week is working hours, or a repeating event made in the event form. It starts on the day in view. Saving makes an ordinary event:
"Time off", Busy, with no reminder and no mail to anyone, tagged as time off (the event's
`time-off` keyword, which other clients keep). Because it is a Busy event, everything that
reads busy time follows it: the conflict note above, [booking pages](003-booking-pages.md),
other mail clients and anyone the calendar is shared with.

Time off is drawn as a thin solid grey outline over the same lines as its time, with the
time-off icon, and its calendar's colour only in the bar every event has, in every view. The
outline is solid because a dashed one marks a draft. Time off covers whatever it is drawn over,
so time off that overlaps other events stays readable. The time it covers is lined: in the week
and day views the whole column for a day off and its hours for part of a day, and in the month
view the whole day. The lines stay put as the view scrolls, so they run on unbroken from the
all-day row into the hours. Time off is not listed under Upcoming events.

Opened in Calendar, time off has the time-off icon beside its title. It shows its days or times,
and for whole days when the person is back ("Back on Mon, 7 Dec", the first weekday after it)
and how many weekdays it takes. Its calendar's dot and name are the last row, as on any event.
It shows no busy status, organizer or people. Its ⋯ menu has **Edit**, which opens the same
small form, and **Delete**. A change from another client keeps the tag.

It is reached from the menu beside **Event** and from the command palette on the desktop, and
from **Add time off** in the Calendar sheet on the phone.

Invitations that fall in time off are not declined on their own; that comes later.

## Out of scope

- Whether the people invited are free. The mail server tells one person about another's busy
  time only from calendars shared with them, and there is no share with a whole company, so
  for most people it would answer nothing. It waits on a company-wide share.
- Suggesting a time that suits everyone.
- Booking pages.
- A warning when accepting an invitation that overlaps.
