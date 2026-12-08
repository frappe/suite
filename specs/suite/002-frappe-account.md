# Frappe Account

Status: accepted

Scope: a person connects their own account on a Frappe site, such as the company's ERPNext, to
Suite, so Suite's apps can read that site as them. Calendar is the first to use it, for holidays
and leave ([Holidays and leave](../calendar/004-holidays-and-leave.md)).

## Setting it up

- A System Manager turns it on in **Frappe Account Settings** and gives the site's address:
  https, or http on this machine for testing, with no path.
- The first person to connect registers this site on the Frappe site as an OAuth app named
  "Suite at <this site>". A site that does not let apps register themselves needs an OAuth
  Client made there by hand; its ID and secret go in the settings, and the settings show the
  redirect URI to give it.
- Pointing the settings at another site, or at another client, forgets every connection.
- The Frappe site sends people back only to the address a client was made with. That address is
  this site's own, from its config, whichever address a person opened Suite at: someone who
  opened it at another address comes back at this one. If this site's address changes, a client
  Suite registered itself is registered again at the next **Connect**, and every connection goes
  with the old one. A client made by hand is left alone: its redirect URI must be changed there.

## Connecting

- Suite's settings show an **ERPNext account** row in Account → Profile, under Password, only
  where a System Manager has turned this on; settings search finds it only there too. Not
  connected, it says "Connect your account on <site> to see your holidays and leave in Calendar"
  and has **Connect**.
- **Connect** opens the Frappe site, where the person signs in and allows Suite. They then come
  back to the page they started from, with Profile open, whether they allowed it or not. A
  sign-in never sends the browser on to another site.
- Signing in there is what ties the two accounts together: no email is matched and no admin
  maps people. One account there is connected to one person here; a second person who signs in
  with it is refused, and the sign-in is ended.
- Once connected, the row says "Connected as <their email there>" and has **Disconnect**, which
  ends the sign-in on the Frappe site and forgets it here.
- Suite keeps the person's sign-in (an access token and a refresh token, encrypted) and renews
  it as it runs out. If the Frappe site turns the renewal down, the connection is gone and the
  person connects again. A Frappe site that cannot be reached, or fails, keeps the connection
  for the next try.
- A sign-in acts with the person's full access on the Frappe site, since Frappe does not narrow
  what an OAuth app may do. Suite's apps only read with it, by fixed calls.
- Whatever an app keeps from reading the site is kept per connection: connecting again, as
  anyone, reads the site afresh.
