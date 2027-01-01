# Mail

Mail is where a person reads, writes and files their email, across one or more
accounts. These are the words the product uses with people: code that follows a
mail protocol keeps that protocol's names, such as thread and mailbox.

## Language

### What people read and write

**Mail**:
Email in general, as a mass noun: "new mail", "no mail in this folder". It has
no plural.
_Avoid_: Mails, Emails

**Message**:
One sent or received item, with its own sender, date and body.
_Avoid_: Mail (for a single item), Email

**Conversation**:
A message and its replies and forwards, shown together. A row in a list is a
conversation.
_Avoid_: Thread, Mail

**Draft**:
A message still being written, not yet sent.
_Avoid_: Unsent mail

**Local copy**:
What the browser keeps of a draft while saving it to the server fails, and
removes once a save lands. It holds the text, recipients and already uploaded
files, never a file still uploading. Normal saving keeps nothing on the device.
Drafts lists it, marked "On this device", until it saves or is discarded.
_Avoid_: Backup, Offline draft, Cache

**Stack**:
A list row folding several conversations in a row from one sender.
_Avoid_: Group, Bundle

**Reaction**:
An emoji a person puts on a message, shown as a chip under it rather than as a
message of its own. It doesn't notify or count as unread, and once delivered it
can't be taken back.
_Avoid_: Emoji reply, Like

### Where mail lives

**Folder**:
A place a message is filed. A message can be in more than one.
_Avoid_: Mailbox, Label

**Inbox**:
The folder for received mail that hasn't been dealt with.

**Sent**:
The folder that keeps the messages you sent. Filing never takes one out of it.

**Drafts**:
The folder that keeps your drafts. Filing never takes one out of it.

**Archive**:
The folder for mail you have dealt with and want to keep.

**Junk**:
The folder for unwanted mail.
_Avoid_: Spam

**Trash**:
The folder for mail you got rid of, kept for 30 days before it is deleted.
_Avoid_: Bin, Deleted items

**Pinned**:
A Conversation held at the top of the Inbox, Sent or one of your own folders until someone unpins it. It
only acts in the folder it was pinned in: filed elsewhere it is ordinary mail, and brought back it is
pinned again.
_Avoid_: Sticky, important

**Snoozed**:
A Conversation put away until a chosen time, waiting in the Snoozed folder. At that time, or sooner if
a reply reaches the Inbox, it is back in the Inbox; a timed return is unread and stays near the top until
you remove it. Archiving, trashing or moving it ends the snooze.
_Avoid_: Deferred, remind me later

**Reply reminder**:
A date set on a message you sent: if nobody has answered the Conversation by then, your message is
back in the Inbox, unread and marked "No reply yet". An answer from anyone else, a reaction included,
ends it quietly; an out-of-office, a bounce or your own follow-up doesn't.
_Avoid_: Follow-up, nudge

**Starred**:
The view of conversations you starred. It is not a folder: starring files
nothing.
_Avoid_: Favourites, Flagged

**Category**:
One part of a split Inbox, shown as a tab: Primary, Updates, Forums, Promotions
or Social. Mail in a category is still in the Inbox.
_Avoid_: Folder, Label, Tab (for the idea rather than the control)

**Primary**:
The category for the Inbox's mail that is in none of the person's turned-on
categories.
_Avoid_: Main, Important

### Who mail is from

**First-time sender**:
An address the account has had no mail from before, Junk aside, and has never written to. Everything it
sends in that first Conversation is marked, until you write to it or accept the address or its domain; a
subdomain is a domain of its own. While it is marked, the Screener's question says so, and links ask
before they open for as long as that question is waiting. An unsubscribe page asks too, though no question
is waiting then: Unsubscribe isn't offered while one is.
_Avoid_: New sender, Unknown sender (that is one waiting in the Screener)

### Whose mail it is

**Account**:
One set of folders and addresses a person can read and send from. A person may
have several. An admin giving someone an account is the one place "mailbox" is
still said.
_Avoid_: Mailbox, Profile

**Email address**:
An address an account sends and receives as. The one place "email" is the right
word.
_Avoid_: Email, Email ID, Mail ID

**Your own mail**:
A message you sent: from one of your email addresses, with its copy in Sent. The copy delivered back
to you, when you were also a recipient, is your own mail too. It is always read, and marking it
unread passes it by; only a reply reminder or a snooze brings it back unread. Mail that comes from
one of your addresses with no copy in Sent, such as a notification or a group's mail, is received
mail like any other.
_Avoid_: Self-sent mail

**All accounts**:
The view that merges every account's folders into one list. Its Inbox is titled
All Inboxes.
_Avoid_: Unified inbox, Merged view

### Getting rid of mail

**Move to Trash**:
Sending mail to Trash, from where it can come back.
_Avoid_: Delete, Remove

**Delete**:
Removing mail for good. It says so only where nothing can bring it back.
_Avoid_: Trash, Remove

**Discard**:
Getting rid of a draft.
_Avoid_: Delete, Trash

### Bringing mail in and taking it out

**Import from another account**:
Copying a person's mail, calendars, contacts or filters into one of their accounts, from a server they sign in to elsewhere (with an app password, OAuth or an access token) or from an archive they upload: a Maildir folder or a Google Takeout, which a Suite export is laid out as. What is already in the account is skipped, so an import that stopped carries on where it left off. In code it is an Account Import.
_Avoid_: Migration, Exchange (for an import)

**Export**:
Taking a copy of an account's mail, calendars, contacts or filters out of Suite as a zip to download, laid out as a Google Takeout so it imports into another account: mail as one mbox, calendars as iCalendar, contacts as vCard and filters as Sieve. The zip can be downloaded for 7 days. In code it is an Account Export.
_Avoid_: Backup, Exchange

## Flagged Ambiguities

- **Unknown sender, Screener, accept and block**: the product still uses all of
  these, and what screening is called waits on its own decision (ticket 013).
- **Outbox**: what it is for is undecided (ticket 020), so it has no definition
  here yet.
