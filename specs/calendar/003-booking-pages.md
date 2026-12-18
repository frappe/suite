# Booking Pages

Status: accepted

Scope: a public page where someone outside the company picks a free time with a host, answers
a few questions and gets an invitation. v1 serves one host per page. The model leaves room for
team pages, which come later. Booking pages follow the busy rules of
[Availability](002-availability.md).

## The page

- A **Booking Page** is kept on the site. The mail server has nothing for it.
- A page has a list of **hosts**. Each host is a user and the calendar their bookings go to.
  v1 allows exactly one host per page.
- Only a page's hosts can change it. A team admin comes later.
- A host makes and changes their pages in Calendar's sidebar on the desktop. Each page can be
  switched off, and its link can be copied from there. On the phone, the sidebar lists the
  pages. Tapping one shows its settings, and the host can copy or open its link. Pages are not
  made or changed there.
- A host sees a page's bookings on the desktop, by clicking the page in the sidebar, in three
  tabs grouped by day. Upcoming means not yet over and not cancelled, soonest first; past
  shows the ones that are over and were not cancelled, from the latest 50. Cancelled shows the cancelled ones: those not
  yet due first, soonest first, then the rest, latest first. Opening one shows the booker's
  email, the time, their answers and any reason for cancelling. The phone does not list
  bookings.
- The list follows the events, past bookings too: a booking whose event the host deleted reads
  as cancelled, and one the host moved shows the event's time and sits in the tab for that
  time. What the list learns is kept on the booking, so the cap and the host's cancel use it too.
  The event's "Booked through" link follows the event the same way.
- The host can cancel an upcoming booking from there, with an optional reason. The event is
  cancelled and the booker gets a cancellation email that says the host cancelled and gives
  the reason, which is the host's own words. The host gets no email for it.
- The host can start a mail to the booker from a booking. It opens Mail's compose window.
- A booking links to its event (Show in calendar), and the event says which page it was
  booked through and opens the booking. Editing the page is in the page's menu.

## The link

- A page is at `/book/<slug>`, for example `suite.frappe.io/book/akash-onboarding`. The slug is
  unique on the site and names no person, so a team page later takes a slug in the same space.
- The host picks the slug. It starts from the page's title.
- A changed slug breaks the old link. The settings say so below the link while it is changed.
- The page works without signing in. A page that is switched off answers as one that does not
  exist.
- The page and the booker's reschedule page carry a small Frappe Calendar mark at the bottom.
  The host leads the page; the product does not.

## Settings

- **Title** and a short **description**, shown to the booker with the host's name and photo.
- **Event title**, optional: how a booking is named on the host's side, for example
  "{Company Name}: {page} with {name}". `{page}`, `{name}` and `{email}` are the page title and
  the booker's name and email; any other name in braces is the answer to the question with that
  label. A placeholder with no value drops out with the separator around it. Left empty, or
  left blank once filled in, the title is "<page title> with <booker's name>".
- **Length**: one per page, for example 60 minutes, and at least 5 minutes. Letting the booker
  pick from several comes later.
- **Slots start** every N minutes within the weekly hours. N starts equal to the length, so a
  60-minute page offers 9:00, 10:00 and 11:00. The other choices are 15 and 30.
- **Buffer**: a slot is offered only when the host is also free for this many minutes before
  and after it. Any busy time counts, not only other bookings. It starts at 0.
- **Minimum notice**: no slot starts sooner than this from now. It starts at 4 hours.
- **How far ahead**: no slot starts more than this many days from today. It starts at 30 days.
- **Weekly hours**: one or more time ranges per weekday, for example Monday 9:00–12:00 and
  14:00–18:00. They start as Monday to Friday, 9:00–17:00.
- **Time zone** of the weekly hours. It starts as the host's. Minimum notice and how far ahead
  count days in this zone too.
- **Calendar** the bookings go to: one of the host's own calendars that they can add events to.
  It starts as their default calendar. The host can make a new calendar for the page from the same list;
  it is named after the page. Its bookings can then be shown, hidden and coloured in the
  sidebar like any calendar. A hidden calendar still blocks times. Deleting the page keeps the
  calendar.
- **Verify the booker's email**, off by default. See [Abuse](#abuse).
- A host takes days off with **Time off** in Calendar
  ([Availability](002-availability.md#time-off)): a Busy all-day event, which the page skips
  like any busy time. Hours for one date come later.

## Free time

- Free slots are worked out on the server from the page's hosts and a rule for combining them.
  v1 has one rule, "every host is free", and one host. Team rules come later.
- A host's busy time comes from the mail server (`Principal/getAvailability`), the call that
  team pages will need for colleagues' time too. It must follow the busy rules of
  [Availability](002-availability.md): free, cancelled and declined events do not count, each
  calendar's "include in availability" is followed, calendars shared with the host are not
  theirs, an all-day event runs to the start of the next day, and events that only touch do not
  overlap. The first slice checks this against the mail server. If the server gets a rule
  wrong, Suite applies these rules to the host's events itself instead.
- The mail server tells nothing about busy time beyond start and end, so a page cannot show
  what the host is doing.
- A slot is offered when it lies inside the weekly hours, starts on the page's grid, meets the
  minimum notice and how far ahead, and every host is free for it with the buffer on each side.

## The booker's time zone

- Slots are shown in the zone of the booker's browser. The page names the zone above the slots,
  and the booker can pick another.
- The booker's email and their reschedule page use the zone they booked in.

## Questions

- Every booker gives their **name** and **email**. Nothing else is asked by default.
- The host adds their own questions, each short text, long text or a phone number, and each
  required or not. A Frappe Cloud site URL is a short-text question. Choice lists and
  checkboxes come later.

## Where

- A **Frappe Meet video call** is on by default, with **a new room for each booking**. The
  host can pick **one room** instead, or switch the call off. With it off, the event and the
  emails carry no link, and the host can ask for a phone number to call instead.
- With one room, everyone who ever booked keeps a link that works for later calls too, so the
  settings say so.
- Other places (another video link, an address) come later.

## A booking

- Each booking is kept on the site as a **Booking**: the page, the host it went to, the
  booker's name and email, their answers, the time and zone they booked in, the event it made
  on the host's calendar, and whether it is booked or cancelled.
- Before a booking is made, the slot is checked again while no other booking of the same hosts
  can be made, so two people cannot take one slot.
- A booking puts an event on the host's calendar, named by the page's event title, the
  answers in its notes, the booker as a guest who has accepted, and the Meet link.
- Suite, not the mail server, sends the booker one email from the host's address: the page's
  title, the time in the booker's zone, the Meet link, the Reschedule and Cancel links, and an
  `.ics`. **Nothing the booker typed is in it**, so the form cannot be used to send someone
  else mail from the host's address. Only the page and the time go in.
- The host gets a "New booking" email with the booker's name, email and answers. Its subject
  and the host's Moved and Cancelled emails use the event title.
- The event is the truth for the time. When the host moves the event in Calendar, the booking
  shows the new time. When the host deletes it, the booking shows as cancelled.
- What the host changes later in Calendar goes out the way any change of theirs does. That
  update carries the event's notes, and so the answers, to the booker.

## Reschedule and cancel

- The booker's email carries a signed link to their booking. The page there shows the booking
  with **Cancel** and **Pick another time**.
- Pick another time offers the page's free slots and moves the same event. The booking's own
  time does not count as busy while it is being moved.
- Cancel takes an optional reason. It cancels the event.
- Both work until the minimum notice before the start. After that the page says it is too late
  and to contact the host.
- While the page is switched off or deleted, the booker can still cancel while the event is
  there, but cannot pick another time; the page says so. While the host cannot sign in, neither
  works, and the page says the host is not taking changes. Each case says to contact the host.
- Deleting a page asks first and names how many upcoming bookings it has. They stay on the
  host's calendar, and their bookers can still cancel them.
- The host gets an email for either, with the reason when one is given. The booker gets the
  moved or cancelled invitation.
- A link stops working once the booking has started or is cancelled.

## Abuse

The page is public and sends mail, so it is limited. Google, Calendly and Cal.com do much the
same: limits and bot checks for everyone, and an emailed code the host can ask for.

- Slot lookups and bookings are rate limited per IP address.
- One email holds at most 2 upcoming bookings on a page. A cancelled booking does not count,
  whether the booker cancelled it, the host did, or the host deleted its event. On a page that
  verifies email the cap is checked only after the code, and the refusal does not say the email
  has bookings.
- The booker's email is one bare address: no list, no display name.
- The form has a hidden field that people do not fill in. A booking that fills it is dropped as
  if it were made.
- **Verify the booker's email**: when it is on, the booker types a 6-digit code mailed to them,
  and only then is the booking made. The code mail carries nothing the booker typed. Codes are
  rate limited per address and per IP address. A code is used up only when the booking is made,
  so a slot taken meanwhile leaves it good for another time.
- At worst, someone books a fake slot and the host cancels it.

## Later

Not in version one:

- Team pages: more than one host, round robin and other rules for combining hosts, colleagues'
  busy time (needs the company free/busy share, frappe/suite#1297), and a team admin.
- Routing by answers, and payments.
- Several lengths per page, hours for one date, a cap on bookings per day.
- Other places to meet, and choice questions.
- A CAPTCHA, and a blocklist of emails and domains.
- Reminders to the booker, and putting a page on another website.
- An old slug that still leads to its page.
- No bookings on holidays: a page switch, on by default, that treats days on the holiday
  calendars the host can see as days off, while birthday calendars never block. It waits for a
  source that marks its holiday calendars as days off, such as the Frappe HR sync.
