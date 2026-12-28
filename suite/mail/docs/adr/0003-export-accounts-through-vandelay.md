# Export accounts through Vandelay, into common formats

An export takes a copy of one of a person's accounts out of Suite as a zip. It runs through Vandelay, as an import does (ADR 0002), in two steps. First Vandelay reads the account into a local archive over JMAP (`vandelay import jmap`), signed in with the app password Suite holds for the person, so the read sees exactly what the person sees and no admin sign-in takes part. Then Suite packs that archive into a zip of files other programs open: mail as a Maildir++ tree or as one mboxrd file per folder, each calendar as one iCalendar file, each address book as one vCard 4.0 file and each filter as one Sieve script. The person chooses any of mail, calendars, contacts and filters, which become Vandelay's `--objects`. This follows Vandelay's own `scripts/export_archive.py`, which turns an archive into a Maildir tree, but writes calendars and contacts in the formats calendar and contacts programs read rather than as JSON.

It replaces the Mail, Contacts and Calendar Exchanges, which each paged through one kind of item over JMAP in Python, each its own way, with their own archive types and filters. Their doctypes, routes, settings and scheduler jobs are removed, and a patch deletes their downloads and working folders. The filters (a folder, dates, a limit) and the `.tgz` and JMAP JSON formats go with them; one export now takes the whole of what it is asked for.

## How it runs

- An export is an `Account Export` row, made by `account_export.start` for one of the person's own accounts; only one runs at a time for an account. Its job runs on the `long` queue for at most six hours.
- The read reuses the import's Vandelay wrapper and its read setting (Mail Settings › Provider Import Read Threads). An export that takes mail counts the messages first with a dry run, so its progress has something to go by: the read is the first half and the packing the second. A read logs one `JMAP GET …/download/… -> 200` line for each message it downloads, which is what the progress counts.
- The packing reads the archive with SQLite and writes the zip entry by entry, so no message stays in memory and nothing is unpacked on the disk beside the zip. Calendars go through `suite.calendar.to_icalendar`, which owns the JSCalendar to iCalendar conversion invitations already use; contacts through the vCard writer that moved here from the Contacts Exchange.
- The archive and the zip live in `private/account_exports/<name>/`, outside `private/files`, so no backup carries them and no File row serves them. The archive is deleted once packed. The zip is served only by `GET /api/suite/mail/account-exports/{name}/download`, to the person whose export it is, for seven days after it completes; then `expire` deletes it. A failed or cancelled export keeps nothing.
- The person is emailed when an export completes or fails, with a link to where they download it.

## Choices in the formats

- Maildir: the Inbox is the root of the tree and every other folder a `.Parent.Child` folder beside it, as Dovecot lays out Maildir++. A dot in a folder's own name becomes `_`, so it is not read as a level. Every message is written under `cur` with its flags (`D F R S T`) in its name. A name such as `1796119200.17.suite:2,FS` has a colon, which Windows cannot extract: a person on Windows takes mbox.
- mbox: one mboxrd file per folder, a subfolder's in a directory named as its parent. Lines are written with `\n`, a line that starts `From ` (after any `>`) gets one more `>`, and whether a message was read, answered, flagged or a draft is kept in the `Status` and `X-Status` headers mail programs read from an mbox.
- A message in several folders is written into each of them, and counted once for each.
- Every file name is made safe in one place (`packing.clean`): no separators, control characters or leading dots, so no name can climb out of its folder in the zip.
