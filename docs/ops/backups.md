# Backup map: Suite production

Where each Suite production data store is backed up, how often, for how
long, and what is still missing. The site is `suite.frappe.io`, which runs
on Frappe Cloud v2. Sizes are approximate, as of December 2026.

| Data store | What lives there | Where backups go | Owner | Cadence | Retention | Status / gap |
| --- | --- | --- | --- | --- | --- | --- |
| Site database (MariaDB) | All DocTypes: documents, metadata, users, settings | Legacy AWS backup bucket, under `sites/<site>/backups/` | Frappe Cloud (Pilot) | Daily | Calendar scheme (below) | Covered. Move to a Cloud v2 bucket: `OPS-17` |
| `private/files` (~45 GB) | Private attachments, and any Drive files still on local disk | Same as the database | Frappe Cloud (Pilot) | Daily | Calendar scheme | Covered. Same move: `OPS-17` |
| `data-store`, `search-index` and `blob-store` in the site folder | Mail's caches of messages, addresses and blobs | None | None | None | None | Not needed. Mail refills them from the mail server; suggestions for addresses only in old mail return when that mail is read again |
| `public/files` (~1.9 GB) | Public attachments | Same as the database | Frappe Cloud (Pilot) | Daily | Calendar scheme | Covered. Same move: `OPS-17` |
| Drive Object Storage bucket (~167 GB) | Drive files and document blobs | None | Frappe Cloud (Cargo) | None | None | **Uncovered.** `DATA-09` |
| Mail (Stalwart, through Mailroom) | Mailbox database, message-body bucket, Redis | Unknown | Mailroom / Suite Cloud | Unknown | Unknown | **Unconfirmed.** Awaiting Mailroom |

Full restore proof across the database, files and Drive blobs is tracked in
`DATA-02`.

## Site database and files

On an ordinary Cloud v2 server, Central gives each server its own Garage
bucket, named `<tenant>-<region>-<server>`. Pilot writes backups there. The
bucket is kept after the server is deleted.

Suite production is the exception. Its new server plan had no backup bucket
at the cutover on 18 Nov 2026, so the site still writes to the legacy AWS
backup bucket. Moving it off that bucket is `OPS-17`.

Pilot checks every hour and starts a backup once 23 hours have passed since
the last successful one. In practice that is one backup a day.

Retention follows a calendar scheme, applied both on the server and in the
bucket:

- Every daily backup is kept for 7 days.
- Sunday backups are kept for 28 days.
- Backups from the 1st of a month are kept for 366 days.
- Backups from 1 January are kept for about 10 years.
- The newest backup is never deleted.

These backups do not include the Drive Object Storage bucket.

## Drive Object Storage bucket

Drive files and document blobs live in Frappe Cloud v2 Object Storage
(Garage), managed by Cargo.

What protects them today:

- Garage keeps each object on several storage nodes (`replication_factor`,
  for example 3). This covers a failed disk or node, nothing else.
- Cargo backs up Garage's metadata index only: a snapshot every 6 hours,
  uploaded hourly, with the last 2 kept per node. It does not back up the
  object bytes.
- Cargo sets no bucket versioning, no lifecycle rules and no offsite copy.

So a delete or an overwrite removes every copy at once. A site database
restore without the matching blobs gives Drive entries that point to
missing or wrong files. Backing up this bucket is `DATA-09`.

**Until `DATA-09` ships and is verified, do not delete the pre-cutover Drive
bucket on AWS.** It is the only independent copy of files uploaded before
the cutover. It does not hold anything uploaded after.

## Drive files still on local disk

About 17 GB of Drive files on production may still use `driver=local`.
While they are local, they are in `private/files` and so in the daily site
backups. Moving them into Object Storage is tracked in the Drive migration
records, starting with
[`production-move-record.md`](../../wayfinder/drive-layer-spec/production-move-record.md).
Once moved, they share the Object Storage gap above.

## Mail

Mail runs on Stalwart, provisioned through Mailroom. Its data is a mailbox
database (Postgres or MySQL), a bucket for message bodies, and Redis.

None of its backups are confirmed. We are waiting on Mailroom / Suite Cloud
(`@s-aga-r`) for answers to these questions:

- Where do the production Stalwart database and message-body bucket live?
- How often are they backed up, and for how long are backups kept?
- Is the message-body bucket on Cargo's Garage? If so, it has the same gap
  as the Drive bucket: no backup and no versioning.

`MAIL-09` backs up the Mailroom control site (secrets, the encryption key
and SSH keys). It does not cover mailbox data.
