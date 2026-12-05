# Drive migration rehearsal runbook

This runbook is for the next full rehearsal of the Drive migration. It runs
the migration on a copy of production data, on a laptop bench. The goal is
to show that the migration loses no data that the source still has, and
that the migrated site works in the browser.

Run the steps in order. Each step gives the command and what a pass looks
like. If a step fails, stop. Do not continue on a half-migrated site.

The rules for Build,
Cleanup and the preflight are in [`drive-layer-spec.md`](drive-layer-spec.md)
§14.

Two related documents:

- [`production-move-record.md`](production-move-record.md) records how
  the first production site was moved to a new server and migrated in one
  window, and what that window taught.
- [`migration-differences.md`](migration-differences.md) lists what people
  notice after the migration, and why.

Most steps here also apply to a production window. Where a step is for
production only, it says so.

## Rules

Breaking a rule is worse than a failed rehearsal.

1. **Never contact production.** Do not send a request to the production
   site or the production bucket. Every S3 call goes to the rehearsal
   bucket. Before any command that talks to S3, confirm the configured
   bucket name.
2. **Never read or print secrets.** Do not print a `site_config.json`. Do
   not open the production config backup, or any access-key file. To check
   the config, print only key names (step 6).
3. **Never put production data in this repository.** That includes names,
   emails, file names, object keys, bucket names, production hostnames,
   counts from the real data, and keys. Keep all evidence under the site's
   `private/` folder, or in the local `drive-rehearsal/` folder.
4. **Do not weaken a check to make a run pass.** Do not set
   `drive_build_accept_skips`. Do not edit the accepted-defects list to
   hide a new defect. If a check fails, find the cause.
5. **Do not supply the production encryption key.** Without it, the
   passwords stored in the restored database cannot be decrypted. This
   is a safety feature.
6. **If code under `suite/drive/patches/` changes during a run, start
   again from a fresh restore.** A resume gives a preview, not proof.
7. **Never run `delete_legacy_objects` against a rehearsal** (step 19).

## Local helper scripts

The bench has a local folder, `drive-rehearsal/`, next to `apps/` and
`sites/`. It is not in any repository, and it must stay that way. It holds
the helper scripts that this runbook names, and the evidence from earlier
runs.

The scripts check the previous run's values before they act: the site
name, its database name, the bucket name and region, the backup file
names, the restored file count, and file names from the previous run.
**Before the run, update these values in each script to match the new
backup and site.** An assertion that fails because of an old value is not
a migration failure. An assertion that fails because the site points at
the wrong bucket is a reason to stop.

| Script | What it does |
|---|---|
| `check-production-denial.py` | Faris runs it. It shows that the rehearsal keys can reach the rehearsal bucket and cannot reach the production bucket. |
| `restore-rehearsal.py` | Restores the database and both file archives. It raises the database packet limit for the restore and sets it back after. |
| `verify-restored-files.py` | Compares every restored file with its archive, by size and SHA-256. |
| `make-site-safe.py` | Mutes email, pauses the scheduler, turns on maintenance mode, and blanks every outbound integration. |
| `snapshot-source.py` | Saves the source census and a private snapshot of the legacy rows. |
| `check-bucket-copy.py` | Heads every legacy S3 object in the rehearsal bucket and compares its size with the `File` row. |
| `run-migration.py` | Runs `bench migrate`, prints progress every minute, and stops if the patch code changes. |
| `verify-migrated-data.py` | Compares the migrated site with the source census. |
| `verify-copied-bytes.py` | Heads every copied and referenced object, then hashes a sample. |
| `collect-browser-cases.py` | Picks real documents, files and owners for the browser checks. |
| `browser-qa.mjs` | Runs the browser checks and blocks every request to a production host. |
| `finish-preview.py` | Runs the data check, the head check, a second migrate and a login check, then turns maintenance mode off. |
| `resume-preview.py` | Resumes a failed run for a preview only. It is not proof. Do not use it in a proof run. |
| `iam-policy.json` | The IAM policy for the rehearsal keys. It denies every bucket except the rehearsal bucket. |

Placeholders in this runbook:

| Placeholder | Meaning |
|---|---|
| `<site>` | the rehearsal site, for example `rehearsal.localhost` |
| `<backup>` | the backup files: database, public files, private files |
| `<rehearsal-bucket>` | the isolated S3 bucket for the rehearsal |
| `<region>` | that bucket's region |
| `<n>` | the run number |
| `https://<site>` | the origin the browser uses for the site, with its port |

Run every command from the bench folder, with `SITE=<site>` set.

## Prerequisites

### 1. Frappe and Suite branches

```bash
git -C apps/frappe branch --show-current   # forge/storage-v2, or develop once frappe/frappe#42407 is merged
git -C apps/suite branch --show-current    # forge/drive-layer, or develop once PR #881 is merged
git -C apps/suite log -1 --oneline
git -C apps/suite status --short | wc -l
```

**Pass:** Frappe has storage v2 (`frappe/storage/` exists). Suite has the
final patch set. Record both commit hashes and the count of uncommitted
files in the report.

Then fingerprint the patch code, so that `run-migration.py` can stop if it
changes:

```bash
python3 - <<'EOF'
import hashlib, json, pathlib
root = pathlib.Path("apps/suite/suite/drive/patches")
manifest = {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob("*.py")}
pathlib.Path("drive-rehearsal/run-<n>-patch-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(len(manifest), "patch files")
EOF
```

### 2. A fresh backup

Faris downloads a new backup of the production site: the database, the
public files and the private files. Do not use the config backup.

**Pass:** the three files exist and are readable. Write their file names
into the scripts (see "Local helper scripts").

Check free disk space first. The private-file archive is extracted in
full, the database grows to several times its compressed size, and the
logs need room. If there is not enough space, ask Faris. Do not delete
anything to make room.

### 3. A case-sensitive disk for the site

macOS disks are case-insensitive by default. Some private files differ
only by case, and they merge on such a disk. Put the site on a
case-sensitive disk image:

```bash
hdiutil create -type SPARSEBUNDLE -size 200g -fs "Case-sensitive APFS" \
  -volname rehearsal-data drive-rehearsal/rehearsal-data.sparsebundle
mkdir -p drive-rehearsal/mounted-data
hdiutil attach drive-rehearsal/rehearsal-data.sparsebundle -mountpoint drive-rehearsal/mounted-data
```

The site is created in step 6 and moved onto this disk there.

### 4. An isolated bucket, with CORS

The rehearsal bucket is a copy of the production bucket. Faris refreshes
it after he takes the backup, so that objects uploaded since the last copy
are present. `aws s3 sync` can skip keys that start with `/`. Step 9 finds
them, and Faris copies them one by one.

The rehearsal keys have only the permissions in `iam-policy.json`.

The bucket needs a CORS rule for every origin the rehearsal is served
from, the Vite port included (spec §14.1). Without it, text previews and
uploads fail in the browser.

```json
{"CORSRules": [
  {"AllowedOrigins": ["http://<site>:8004", "http://<site>:8084"],
   "AllowedMethods": ["GET", "HEAD", "POST"],
   "AllowedHeaders": ["*"],
   "MaxAgeSeconds": 3000}
]}
```

```bash
aws s3api put-bucket-cors --bucket <rehearsal-bucket> --cors-configuration file://cors.json
aws s3api get-bucket-cors --bucket <rehearsal-bucket>
```

**Pass:** `get-bucket-cors` shows the rule with the rehearsal origins.

Build reads every legacy object in full to compute its checksum, so a
full run downloads the whole bucket once. Tell Faris before the first
full run, because S3 charges for that transfer.

Build computes every checksum itself. It does not read checksums from
the ledger of the tool that copied the bucket, even when that tool
verified each object. On a production window this read is the longest
part of the storage phase. Reusing the ledger would need a change under
`suite/drive/patches/` and so a new full rehearsal (rule 6). It was
considered for the first production window and not done. Plan the window
with the full read.

### 5. Chrome for Testing

The browser checks use Playwright over the Chrome DevTools protocol. Use
Chrome for Testing, headless, with its own profile folder:

```bash
npx @puppeteer/browsers install chrome@stable
"<path printed above>" --headless=new --remote-debugging-port=9222 \
  --user-data-dir="$PWD/drive-rehearsal/chrome-profile" about:blank &
curl -s http://127.0.0.1:9222/json/version
```

**Pass:** `curl` prints the browser version. Do not run the browser with a
window: it takes keyboard focus from the person at the laptop. If another
agent already runs a shared browser on port 9222, use your own browser
context in it and close only that context when done.

## Restore and make the site safe

### 6. Create the site and add the rehearsal credentials

```bash
bench new-site $SITE --db-socket /tmp/mysql.sock --admin-password <admin-password>
mv sites/$SITE drive-rehearsal/mounted-data/$SITE
ln -s "$PWD/drive-rehearsal/mounted-data/$SITE" sites/$SITE
bench --site $SITE set-config mute_emails 1
bench --site $SITE set-config pause_scheduler 1
bench --site $SITE set-config maintenance_mode 1
```

Faris adds `storage_driver_config` to the site config himself:

```json
"storage_driver_config": {
  "bucket": "<rehearsal-bucket>",
  "region": "<region>",
  "access_key_id": "…",
  "secret_access_key": "…"
}
```

Check it without printing secrets:

```bash
python3 -c "import json;c=json.load(open('sites/$SITE/site_config.json'))['storage_driver_config'];print(c['bucket'], sorted(c))"
chmod 600 sites/$SITE/site_config.json
```

**Pass:** the bucket is `<rehearsal-bucket>`, and the key names are the
four above. There is no `endpoint_url`.

Then Faris runs `python3 drive-rehearsal/check-production-denial.py`.

**Pass:** it prints `PASS: rehearsal access works; production HEAD access
is denied.` If it prints anything else, stop. Do not restore.

### 7. Restore the backup

```bash
python3 drive-rehearsal/restore-rehearsal.py --run-label run-<n>
env/bin/python drive-rehearsal/verify-restored-files.py
```

Frappe warns that the backup's encryption key is missing. Do not supply
it.

**Pass:** the restore exits 0 with no SQL error codes, and its result says
the site was restored with files. Every restored file matches its archive
by size and SHA-256, with zero differences. Record the restore time.

### 8. Make the site safe

Do this before `bench migrate` and before any request to the site.

```bash
env/bin/python drive-rehearsal/make-site-safe.py
bench --site $SITE scheduler disable
bench --site $SITE set-config drive_cleanup_backup "<backup>"
```

The script:

- sets `mute_emails`, `pause_scheduler` and `maintenance_mode`
- turns on `storage_v2` with the S3 driver
- sets `host_name` and `socketio_port` to the local services
- turns off incoming and outgoing mail on every Email Account
- points the legacy Drive Disk Settings at the rehearsal bucket, and
  removes the legacy S3 keys and their saved passwords
- blanks the Mail, Meet and Suite Settings server addresses, the Suite
  Cloud connection, the media server and the recorder
- blanks every other single setting that names a production host

It saves what it changed to `private/rehearsal-safety.json`.

Then check the site config for anything else that points outside the
laptop, by key names only:

```bash
python3 -c "import json;c=json.load(open('sites/$SITE/site_config.json'));print(sorted(c)); print(sorted((c.get('mail') or {})))"
```

**Pass:** the script reports zero remaining production references. The
site config has no `mail` server address. `bench --site $SITE scheduler
status` says the scheduler is disabled. Ask Faris to stop the bench's
background worker until step 13, so that no queued job runs during the
migrate.

Keep the Redis queue running. Stop only the worker. During a migrate,
if the Redis queue does not answer, Frappe runs every job that a patch
queues inside the migrate itself (`frappe/utils/background_jobs.py`,
`enqueue`). The Mail jobs of step 12 would then run at once, before
anyone can hold them.

## Before the migrate

### 9. Census and bucket check

```bash
env/bin/python drive-rehearsal/snapshot-source.py
env/bin/python drive-rehearsal/check-bucket-copy.py
```

`snapshot-source.py` saves `private/rehearsal-census-before.json`: rows per
legacy table, files per source, bytes, and files per owner under anonymous
labels. These are the expected numbers after Build.

`check-bucket-copy.py` heads every legacy S3 object and saves
`private/rehearsal-bucket-copy.json`. It reports found, missing and
size-mismatch counts per key layout. Folder rows have no object, so their
"missing" status does not count.

**Pass:** missing and size-mismatch counts match the previous run's
accepted defects, plus any defect on a file added since. If many keys that
start with `/` are missing, the bucket copy skipped them. Tell Faris; he
copies them one by one, then run the check again.

### 10. Preflight over every object

Preflight is read-only. Run it over every object, not the default sample:

```bash
bench --site $SITE execute suite.drive.patches.build.preflight.check \
  --kwargs "{'every_object': True}" | tee sites/$SITE/private/preflight-run-<n>.txt
chmod 600 sites/$SITE/private/preflight-run-<n>.txt
```

The output names real files, so it stays in `private/`.

The preflight also checks the server. MariaDB's global
`max_allowed_packet` must be at least 64 MiB, and Node 22.13 or newer must
be on the `PATH` of the bench user. Raise the packet limit before this step,
as step 14 shows, and keep it raised until after step 14. The bucket names
must match exactly. The two endpoints can differ only by a trailing slash or
by the case of the scheme and host.

A defect is `missing` (no object at the key), `size_differs` (the object
is not the size in `File.file_size`), or `no_object_path` (the URL names no
key). A defect on a Removed row never blocks. A defect on an Active or
Trashed row blocks unless it is on the accepted-defects list (spec §14.1).

**Build the accepted-defects list:**

1. Start from the blocking defects that preflight reports. The printed
   list is cut short, so take the full set from
   `private/rehearsal-bucket-copy.json`: every non-folder row whose source
   status is not Removed and whose status is `missing` or `size_mismatch`.
   Add the `no_object_path` rows from the preflight output.
2. Compare it with the previous run's list. Old entries that still match
   carry over. Mark every entry that is new.
3. Faris checks each new entry against the production bucket himself. The
   agent never does. A defect is accepted only when the source has the
   same defect, so that no run can bring the bytes back.
4. Write the list to `private/accepted-defects.json`, one entry per defect:

   ```json
   {"defects": [
     {"file": "<File name>", "key": "<object key>",
      "defect": "missing", "note": "<why it is accepted, and who checked>"}
   ]}
   ```

   Use `size_differs` for a size mismatch. The key is the decoded key, as
   the preflight prints it.
5. Point the site at it, and run the preflight again:

   ```bash
   chmod 600 sites/$SITE/private/accepted-defects.json
   bench --site $SITE set-config drive_preflight_accepted_defects private/accepted-defects.json
   bench --site $SITE execute suite.drive.patches.build.preflight.check \
     --kwargs "{'every_object': True}"
   ```

**Pass:** the first line is `Drive Build preflight: GO`. There are zero
blocking defects and zero stale entries. The accepted count equals the
number of entries in the list. Record the counts of accepted defects,
defects on Removed rows, and bytes Build cannot reach. If an entry is
stale, the object has come back: remove the entry and run again.

### 11. Dry run

```bash
bench --site $SITE execute suite.drive.patches.build.dry_run.run
```

It saves `private/drive-build-dry-run-<UTC>.json`.

**Pass:** every refusing skip counter is zero. Record the predicted roots,
nodes per kind, renames, broken folder chains and Removed rows. Step 13
compares Build's report with these.

## The migration

### 12. Build and Cleanup in one migrate

One `bench migrate` runs Build, then Cleanup. Run it through the runner,
with the laptop kept awake:

```bash
caffeinate -i env/bin/python drive-rehearsal/run-migration.py --run-number <n>
```

The runner checks the bucket, the safety settings and the patch
fingerprint. It refuses if `drive_build_accept_skips` is set or if an
earlier run left a Build or Cleanup state file. It raises the database
packet limit to 64 MiB for the run, because some Writer bodies are larger
than the default, and sets it back after. The raw log goes to
`private/migrate-run-<n>.raw.log`.

While it runs:

- Every minute it prints the elapsed time, the S3 rows seen, the bytes
  copied, the objects missing and the phases completed.
- When the storage, tree and grants phases are complete, check the
  history indexes (B108). This must list an index that starts with
  `doc, creation, name`:

  ```bash
  echo 'SHOW INDEX FROM `tabWriter Version`' | bench --site $SITE mariadb
  ```

- Do not stop the run to test a resume. The runner refuses to start when
  a Build state file exists, so it cannot continue a stopped run. A stop
  and resume test is useful (Build skips objects already at their
  destination), but do it in a separate run, after adding a resume
  option to the runner.

If Build refuses because of reachable skips, it writes
`private/drive-build-skipped.json`. Stop and show Faris the list. On any
other failure, save the traceback and `private/drive-build-state.json`,
find the cause, and start again from step 6 after a fix.

In production only, Faris can accept the skips with
`bench --site <site> set-config drive_build_accept_skips 1` and migrate
again. Accepting means that the listed rows leave Drive: Build gives them no
node, and Cleanup reads the same key, lets the same rows through its
reachable-node check, and deletes their `File` rows. After the migrate, the
backup named in `drive_cleanup_backup` is the only copy of these rows. Keep
`drive-build-skipped.json` with the migration evidence.

**After a database-only restore.** Build and Cleanup each keep a marker in
the database that matches their state file. If the database is restored
without `private/`, for example by Frappe Cloud after a failed migrate, the
next migrate refuses with "does not belong to this database" and names the
file. If the restored database is the backup taken before the migrate, move
every `drive-build-*` and `drive-cleanup-*` file and folder in `private/`
into a dated folder, and migrate again. Build copies nothing twice and
records every copy in a new copy ledger. If the restored database is not
that backup, restore the database and `private/` from the same backup. A
migrate that continues a matching state file prints
`Resuming the Drive migration from <file>`.

**Mail jobs that the migrate queues.** `forge/drive-layer` also changes
Mail. Three Mail patches queue background jobs during the migrate:
`suite.mail.patches.move_screener_to_unscreened_keyword`,
`suite.mail.patches.turn_reject_rules_into_spam` and
`suite.mail.patches.rebuild_screening_gates #delivery-reports`. When a
worker starts, these jobs open a session for every mail account. They
rebuild the account's Sieve script on the mail server, move the mail that
waits in its Screener folder into the Inbox with the `unscreened`
keyword, and delete the empty folder.

The mail server is outside the site. A way back does not undo these
jobs: after a way back, the old code finds the new scripts, and mail that
was moved stays in the Inbox. No mail is lost.

On a rehearsal the copy has no mail credentials, so the jobs do nothing.
In production, hold them until the site is open:

1. Before any worker starts, take every queued job whose method starts
   with `suite.mail.` off the Redis queue. Save each job's method and
   arguments to a file under `private/`, mode 600. The arguments name
   accounts.
2. Leave every other job queued. The thumbnail backfill (job id
   `drive-preview-backfill`) must stay.
3. If a `suite.mail.` job is already running, stop and find out why.
4. Release the held jobs (queue them again from the file) after the site
   is open and the write checks pass.
5. Ten minutes after the release, read the Error Log ("Logs and errors").

Practice the hold and the release on the rehearsal, with a dry run first.
While the jobs are held, do not change Mail folders, filters or screening
in the browser. Each of these rebuilds that account's Sieve script at
once, with the new code.

**Pass:** the runner exits 0 with no changed patch files.

**Record:**

- wall time, and the time each phase completed: storage, tree, grants,
  history, content, Cleanup (from `private/migrate-run-<n>-result.json`)
- from `private/drive-build-report.json`, the counters in spec §14.9:
  `s3_objects_copied`, `s3_bytes_copied`, `removed_rows_skipped`,
  `broken_chains_skipped`, `blobless_nodes`, `title_renames`,
  `grant_rows_dropped`, `links_minted`, `creator_grants_minted`,
  `creator_denies_overridden`, `docshare_rows_dropped`,
  `orphan_content_docs_adopted`, `media_nodes_created`,
  `slide_elements_rewritten`, `deck_previews_skipped`, `template_nodes_created`,
  `writer_templates_converted`
- from the report's `evidence.content` section: `writer_media_copied` and
  `borrowed_duplicates_collapsed` (B112), `writer_images_wrapped` (B113),
  `writer_media_references_missing`, `media_references_missing_file_rows`
  and `sheet_snapshots_missing`
- from the report's `evidence.s3_copy` section, the copy timing (see
  below)
- from `private/drive-build-skipped.json`: the `missing_bytes` count, and
  that it matches the accepted defects and the unreachable rows from the
  preflight
- from `private/drive-cleanup-state.json`: that every phase is complete

**Read the copy timing.** `evidence.s3_copy` in
`private/drive-build-report.json` describes the S3 copy of this run only:

| Field | Meaning |
|---|---|
| `workers` | Threads that read and copied objects (`drive_build_copy_workers`, default 8, at most 32). |
| `seconds` | Wall time of the copy step. |
| `objects_copied` | Objects copied to a new key. |
| `objects_reused` | Rows linked to content that was already copied. |
| `bytes_read` | Bytes Build downloaded to hash. Every object is read once. |
| `bytes_copied` | Bytes of the new objects. The copy runs inside the bucket, so these bytes do not pass through the bench. |
| `objects_per_second` | `objects_copied` plus `objects_reused`, divided by `seconds`. |
| `bytes_read_per_second` | `bytes_read` divided by `seconds`. |
| `removed_skipped` | Rows with status Removed that no document names. Legacy Drive deleted their objects, Build makes no node for them and Cleanup deletes the rows, so Build does not read or copy them. They are not in `missing_bytes`. |

Use `seconds` to estimate the production downtime of the copy: scale it
by the production object count and bytes. The read is the main cost. If
`bytes_read_per_second` is well below the bench's network speed, try more
workers on the next run, before the migrate:

```bash
bench --site $SITE set-config drive_build_copy_workers 16
```

A resumed run reports only the work it did itself.

### 13. Check the migrated data

```bash
env/bin/python drive-rehearsal/verify-migrated-data.py
```

`verify-migrated-data.py` still checks the Sheet baseline from the
previous run. Replace that check with one for this run's data, or remove
it, before running.

**Pass:** zero failures. In particular:

- Every reachable legacy file and folder is a Drive node, or is in the
  skip file with a reason.
- Every node's size and type match its blob.
- Every owner keeps at least EDIT on their own nodes.
- A sample of real shares keeps at least its source role.
- Every Writer document, Sheet and Presentation has a node, and the node
  links back to it.
- Node counts per kind match the dry run (step 11), except for the
  differences the report explains.

## A second migrate

### 14. The second migrate must change nothing

Count the main tables before and after:

```bash
cat > drive-rehearsal/counts.sql <<'EOF'
SELECT 'nodes', COUNT(*) FROM `tabDrive Node`
UNION ALL SELECT 'versions', COUNT(*) FROM `tabDrive Node Version`
UNION ALL SELECT 'grants', COUNT(*) FROM `tabDrive Grant`
UNION ALL SELECT 'blobs', COUNT(*) FROM `tabFile Blob`
UNION ALL SELECT 'files', COUNT(*) FROM `tabFile`
UNION ALL SELECT 'previews', COUNT(*) FROM `tabDrive Node Preview`;
EOF
bench --site $SITE mariadb < drive-rehearsal/counts.sql > drive-rehearsal/counts-before.txt
wc -l < sites/$SITE/private/drive-build-copied-objects.jsonl
time bench --site $SITE migrate
bench --site $SITE mariadb < drive-rehearsal/counts.sql > drive-rehearsal/counts-after.txt
diff drive-rehearsal/counts-before.txt drive-rehearsal/counts-after.txt
wc -l < sites/$SITE/private/drive-build-copied-objects.jsonl
```

This migrate also needs the 64 MiB packet limit. Before it, note the
current value and raise it, as the database root user:

```bash
mariadb --socket=/tmp/mysql.sock -u <db-root-user> -N -e 'SELECT @@global.max_allowed_packet'
mariadb --socket=/tmp/mysql.sock -u <db-root-user> -e 'SET GLOBAL max_allowed_packet=67108864'
```

After it, set the noted value back. `finish-preview.py` does the same
around its own second migrate. It also runs the data check from step 13,
the head check from step 15 and a login check.

**Pass:** the migrate exits 0. `diff` prints nothing. The copy ledger has
the same number of lines. The legacy tables and columns that Cleanup
dropped are still gone. Record the time.

## Byte checks

### 15. Every object, and a checksum sample

```bash
env/bin/python drive-rehearsal/verify-copied-bytes.py --head-only
env/bin/python drive-rehearsal/verify-copied-bytes.py --hash-workers 4
```

The first command heads every object in the copy ledger and every blob
that a node or version references, and compares its size. The second also
computes the full SHA-256 of a sample and compares it with the checksum in
the blob. The sample is the first 50 objects per legacy key layout, every
object under 1 MB, the 20 largest objects, and every local blob.

`--reuse-evidence <earlier evidence file>` reuses a checksum from an
earlier check only when the bucket, key, checksum and size all agree.

**Pass:** zero missing objects, zero size differences, zero checksum
differences. Record the number of objects, the bytes hashed and the
time. Faris has asked for a checksum of every file at least once. Offer it
as an overnight run.

## Thumbnail backfill

### 16. Run the backfill

At its end, Cleanup queues one preview backfill on the long queue. It makes
a thumbnail for every migrated file that can have one: images, videos and
PDFs.

For the rehearsal, run it in the foreground, so that it can be timed. The
background worker is still stopped from step 8.

```bash
bench --site $SITE execute frappe.db.get_single_value --args "['Drive Disk Settings', 'preview_size']"
time bench --site $SITE execute suite.drive._core.previews.backfill_missing | tee drive-rehearsal/backfill-run-<n>.txt
```

The backfill prints `made`, `skipped`, `failed` and `seconds`.

**To resume:** press Ctrl+C, then run the same command again. A cursor in
the site's Redis cache records the last file tried, and the next run
continues after it. Do not restart or flush the Redis cache in between.
If the cursor is lost, the next run starts from the beginning but passes
over every file that already has a preview, so it costs time only.

A file that fails to render is logged and passed over. Count the
failures, and group them by type and error message. The Error Log is in
the site's log database, not in MariaDB ("Logs and errors"):

```bash
bench --site $SITE console <<'PY'
from frappe.utils.logging import get_log_db, log_table
qb, t = log_table("Error Log")
rows = get_log_db().sql(
    qb.from_(t).select(t.name, t.creation)
    .where((t.method == "Drive: could not render a preview") & (t.creation >= "<backfill start>"))
)
print(len(rows))
PY
```

When Faris starts the background worker again, it runs the queued
backfill. That run tries the failed files once more and should make no
other preview.

**Pass:** the backfill completes. Every failure has a known cause.

**Record:**

- the `preview_size` value before the migrate (after step 8) and after
- `made`, `skipped`, `failed` and the time
- failures per type: images, videos, PDFs
- the pixel size of a few previews: the longest side must equal
  `preview_size`
- for each failed video, the error message. Since `ea4d230a8`, an MP4
  whose index comes after the video data renders, so a failure on such a
  file is new. A damaged, truncated or encrypted file is expected to fail.

## Sheets and Writer conversion

The same steps apply to the production cutover.

A Sheet or Writer document made before collaboration has no log. It must
be converted before anyone can edit it. On the migrate that first turns
collaboration on for an app, the patches
`suite.sheets.patches.turn_collaboration_on` and
`suite.writer.patches.turn_collaboration_on` also set **Pause
conversion** for the app in Suite Collab Settings. The pause
stops only the background run, which converts every old document. A
document that someone opens is converted at once, paused or not.

### Prerequisites

Check these on the server, as the user that runs the workers:

```bash
node --version    # v22.13 or newer, on the workers' PATH
bench build --app suite
ls -l apps/suite/suite/sheets/content/dist/converter.cjs apps/suite/suite/writer/content/dist/converter.cjs
```

`bench build --app suite` runs `yarn build` in the app. That build makes
the converters, with `vite build --mode converter` in `frontend/`. A
converter is used only when it holds the version in
`suite/<app>/content/converter-version.json`, so build again after every
update.

Without Node or a converter, nothing converts: not the background run,
and not a document that someone opens. Each `bench migrate` prints
`Collaborative documents can't be upgraded: ...` when Node or the
scheduler is missing. System Managers get one notification for each
cause. A missing or old converter is not printed. It shows only as the
Error Log in "Watch the backlog".

Conversion runs as background jobs. A document that someone opens needs
a worker for the `collab` queue, or the `default` queue when the bench
has no `collab` worker. The background run needs the scheduler and a
`long` worker.

### What people see

- A document that is not converted opens read-only. A Sheet shows the
  banner "This spreadsheet is being upgraded for editing together. It is
  read-only until then."
- Opening it queues its conversion. A small sheet converts in a few
  seconds after the job starts. A Sheet tab checks again every five
  seconds; a Writer tab is told by a realtime event. Both become editable
  without a reload.
- Each open of a waiting document queues it, at most once a minute
  however many people open it. A tab that stays open does not queue it
  again: a document whose job did not convert it, for example with no
  converter, is asked for again only when someone opens it again.
- A document that the converter refused stays read-only, and opening it
  does not queue it again. A Sheet shows "This spreadsheet couldn't be
  upgraded, so it stays read-only." One refused as too large shows "This
  spreadsheet is too large to edit together, so it stays read-only." A
  System Manager also sees the reason. Find these documents with the
  outcomes query below.

### Clear the pause

After `bench build`, the restart, and a check that some opened documents
converted, clear the pause. In Desk, open Suite Collab Settings and clear
**Pause conversion** on the `sheets` and `writer` rows. Then the
scheduler converts the rest of the backlog, newest first, about every
four minutes, for up to ten minutes for each run.

Keep the pause set if the server cannot take the load of the background
run during working hours. Documents that people open still convert.

### Watch the backlog

Documents that wait for conversion:

```sql
SELECT COUNT(*) FROM `tabSheet` s
JOIN `tabDrive Node` n ON n.name = s.node AND n.state = 'Active'
LEFT JOIN `__sheets_content_doc` d ON d.node = s.node AND d.mode != 'purged'
WHERE d.id IS NULL;
```

Outcomes so far, and the refusals to explain:

```sql
SELECT outcome, reason, COUNT(*) FROM `__sheets_content_conversion`
GROUP BY outcome, reason;
```

For Writer, use `tabWriter Document`, `__writer_content_doc` and
`__writer_content_conversion`. A run that did not start leaves an Error
Log titled `Collab conversion: <app> did not run`, once an hour for each
reason.

**Pass:** the waiting count falls to the refusals only. Every refusal has
a known cause.

## Two nightly Drive jobs

On a rehearsal the scheduler stays paused, so no daily job ever runs on
migrated data. In production the scheduler starts when the site opens.
Two daily Drive jobs then make large changes that people did not ask for.
Stop both before the scheduler starts. Start `thin_versions` again only
after the 1-year ladder below is in the site config (#1267). Start
`sweep_unused_document_media` again only once the deployed build includes
the #1268 fix, which keeps every picture a stored version names.

- `suite.drive.jobs.thin_versions` applies the retention ladder (spec
  §9.1) to every document. Build ports every old Writer version and Sheet
  snapshot as an `auto` version, and the default ladder keeps no `auto`
  version older than 90 days. With the default, the first run deletes
  most ported history, and many documents keep no version at all. Only
  `named`, `milestone` and pinned versions stay. The current content is
  not touched. The rows are deleted and the bytes follow, so this cannot
  be undone on the site. The decision on #1267 is to keep one year of
  `auto` versions instead, one per week from 30 days to 365 days.
- `suite.drive.jobs.sweep_unused_document_media` deletes every picture of
  a deck or Writer document that is older than 7 days and that neither the
  document nor any of its stored versions names (spec §10.6). It does not
  go through Trash: nobody sees it, and the bytes are released from the
  owner's quota at once. Slide thumbnails that still work through their
  old file address are kept. Right after a migration the first runs delete
  many pictures that the old app kept but no body or version shows. This
  cannot be undone on the site.

The two jobs run on a queue with a 300 second limit, so a first run can
take several nights. Work that is done stays done.

Stop them while the scheduler is still paused:

```bash
bench --site $SITE console <<'PY'
for m in ("suite.drive.jobs.thin_versions", "suite.drive.jobs.sweep_unused_document_media"):
    frappe.db.set_value("Scheduled Job Type", {"method": m}, "stopped", 1)
frappe.db.commit()
print(sorted((r.method.rsplit(".", 1)[1], r.stopped) for r in frappe.get_all(
    "Scheduled Job Type", filters={"method": ["like", "suite.drive.jobs.%"]}, fields=["method", "stopped"])))
PY
```

**Pass:** `stopped` is 1 for these two jobs and 0 for the other Drive
jobs. The scheduler reads this column on every tick
(`frappe/utils/scheduler.py`, `enqueue_events`), and a later migrate keeps
it. Nothing else pauses the media sweep.

If the check fails, do not start the scheduler.

### Start `thin_versions` with the 1-year ladder

Set the ladder first, then start the job. `drive_version_ladder` takes
only the tiers it changes; the rest keep their defaults (spec §9.1).
`8760` is `24 * 365` hours.

```bash
bench --site $SITE set-config drive_version_ladder '{"weekly_until_hours": 8760}' --parse-json
bench --site $SITE console <<'PY'
from suite.drive._core.versions import _normalized_ladder
print(_normalized_ladder(None))
frappe.db.set_value("Scheduled Job Type", {"method": "suite.drive.jobs.thin_versions"}, "stopped", 0)
frappe.db.commit()
print(sorted((r.method.rsplit(".", 1)[1], r.stopped) for r in frappe.get_all(
    "Scheduled Job Type", filters={"method": ["like", "suite.drive.jobs.%"]}, fields=["method", "stopped"])))
PY
```

**Pass:** the ladder prints `weekly_until_hours: 8760` with the other
tiers at their defaults (24, 168, 720). `thin_versions` shows `stopped`
0, and `sweep_unused_document_media` still shows 1.

Do not start `thin_versions` without the ladder in the site config. Its
first run with the default would delete ported history older than 90
days.

### Start `sweep_unused_document_media` once #1268 is deployed

First confirm the deployed Suite commit includes the #1268 fix (PR
#1547). An older build trashes pictures that only an old version shows,
so keep the job stopped on it. Then start the job:

```bash
bench --site $SITE console <<'PY'
frappe.db.set_value("Scheduled Job Type", {"method": "suite.drive.jobs.sweep_unused_document_media"}, "stopped", 0)
frappe.db.commit()
print(sorted((r.method.rsplit(".", 1)[1], r.stopped) for r in frappe.get_all(
    "Scheduled Job Type", filters={"method": ["like", "suite.drive.jobs.%"]}, fields=["method", "stopped"])))
PY
```

**Pass:** every Drive job, `sweep_unused_document_media` included, shows
`stopped` 0. The first nights remove the pictures that the old apps kept
but no body or version names. After the first run, look for Error Logs
titled `Drive: could not sweep one document's media`. Each is one
document the sweep skipped with all its pictures kept, and it says why.

## Browser checks

### 17. Open the site in the browser

First hold the Mail jobs (step 12) if the site can reach a mail server.
Then ask Faris to start the background worker again. Then:

```bash
bench --site $SITE set-config maintenance_mode 0
env/bin/python drive-rehearsal/collect-browser-cases.py
node drive-rehearsal/browser-qa.mjs
```

If the Administrator login returns 401, reset its password with
`bench --site $SITE set-admin-password <admin-password>`.

`browser-qa.mjs` blocks every request to a production host before it
leaves the browser, and counts it. Keep that guard in every check you add.

It checks, as Administrator:

- 10 Presentations with pictures: no broken picture
- 10 Writer documents with pictures: every picture in the source is shown
- 3 Sheets: the grid loads
- an image, a PDF and a large video: each previews, and Download saves a
  file of the right size
- every user picture and the Suite logo load
- an old file link and an old folder link redirect to the new page
- 3 real owners, by impersonation: My files, Shared with me, Starred,
  Recent, Trash, a deep folder, and their documents open

Add these new cases, by hand or in the script:

- **PDFs open in the page,** not as a download.
- **Text and Markdown previews** show their content. These read from the
  bucket through a signed link, so they need the CORS rule.
- **Uploads:** as Administrator, upload a small file with made-up content
  into a new test folder. It appears, previews and downloads. The upload
  posts straight to the bucket, so it also needs the CORS rule.
- **Download saves the file** with its name and full size.
- **A picture inside a document opens by its own link:** open the
  picture's link in a new tab. It loads.
- **Thumbnails** show in the grid view for images, videos and PDFs.

Three checks found real bugs before the first production window. Run
each of them on every rehearsal:

- **A share link, as a person who is not signed in.** In a private
  window, open a file link, a folder link (list and grid), an edit link
  and a password link. Preview each kind: PDF (also at phone width),
  image, text, Markdown, audio, video and a DOCX file. Download each one.
  The bytes come from a signed storage address that the page gets from
  `GET nodes/<id>/content-url` (PR #1257). Check in the Network tab that
  the link code never goes to the storage host. Before #1257 every
  preview and download failed with 404 for such a person, while the owner
  saw no fault.
- **Pictures in composite decks.** Open every composite deck as an
  admin, and a public composite through its link in a private window.
  Every picture loads, also in slideshow mode after the signed links are
  renewed (they live 15 minutes, spec §6.8). The pictures are children of
  the decks that the composite names, not of the composite (spec §6.6).
  Before PR #1250 every picture in a composite was blank.
- **A picture pasted into a new Writer document in its first seconds.**
  Create a Writer document and paste an image at once, before the editor
  has loaded. The page must refuse it with "Wait a moment for the document
  to open, then try again" (PR #1252), not drop it with no message. Paste
  again after the document has loaded: the picture uploads.

Keep the Network tab open, filtered to status 400 and above, for every
check. Read "Logs and errors" for the answers that are expected.

**Pass:** every check passes. Writer is 10 of 10 now that B112 and B113 are
fixed. Zero page errors, zero CORS errors in the console, and zero blocked
production requests. Screenshots and results stay in `private/`.

## Mail and Calendar

### 18. Guards, if Mail and Calendar are connected

The restored database holds Mail account rows for real users. Their
passwords are encrypted with the production key, which the rehearsal does
not have, so they cannot be used. Keep it that way.

`make-site-safe.py` blanks the Mail server address. Leave it blank unless
Faris needs Mail on the rehearsal. If he connects Mail and Calendar:

- Connect only Faris's own mailbox.
- `mute_emails` stops Frappe's email queue only. It does not stop mail sent
  through the mail server. Do not send mail, replies or calendar invites to
  anyone but Faris's own address.
- Do not impersonate other users while Mail is connected. An action as
  another user could send mail or an invite to a real person. Run the
  owner checks in step 17 before Mail is connected, or after it is
  disconnected.
- Keep the scheduler paused, so that no sync or reminder job runs.
- Before teardown, remove the stored mailbox credentials and the server
  address (step 19).

## Teardown

### 19. When Faris says the rehearsals are done

**Never run `delete_legacy_objects` against a rehearsal.** The legacy
objects in the rehearsal bucket are the source for the next rehearsal.
Deleting them means copying the production bucket again.

1. **Remove credentials.**

   ```bash
   bench --site $SITE set-config storage_driver_config None
   bench --site $SITE set-config drive_preflight_accepted_defects None
   python3 -c "import json;print(sorted(json.load(open('sites/$SITE/site_config.json'))))"
   ```

   Frappe removes a key set to `None`. If Mail was connected, remove
   Faris's mailbox credentials from his User Settings row and blank the
   Mail server address. Faris deletes the rehearsal IAM keys.
2. **Stop the services** that serve the site, and the browser. Delete
   `drive-rehearsal/chrome-profile`: it holds cookies and cached pages.
3. **Drop the site** without a backup, then delete any archived copy:

   ```bash
   bench drop-site $SITE --db-root-username <db-root-user> --no-backup --force
   ls archived_sites/ 2>/dev/null
   ```

4. **Delete the restored data.** Detach the disk image and delete it. It
   holds the restored files and all private evidence. Removing only the
   site's symlink is not enough.

   ```bash
   hdiutil detach drive-rehearsal/mounted-data
   rm -rf drive-rehearsal/rehearsal-data.sparsebundle
   ```

   Also delete the count files, backfill output and browser downloads in
   `drive-rehearsal/`. Keep a run report only if it holds counts and no
   personal data.
5. **Faris deletes** the backup files and, once no rehearsal is left, the
   rehearsal bucket.

## Logs and errors

### Where the Error Log is

The Frappe version on `forge/storage-v2` keeps the Error Log in the
site's SQLite log database, `private/files/sqlite.db`
(`frappe.utils.logging.get_log_db`). It does not write the MariaDB table
`tabError Log`. That table still exists on a migrated site, with its old
rows. A query on it returns no new row, which looks like "no errors".
This happened on the first production window: every Error Log check that
read the MariaDB table proved nothing.

Read the Error Log in Desk, or through the log database:

```bash
bench --site $SITE console <<'PY'
from frappe.utils.logging import get_log_db, log_table
qb, t = log_table("Error Log")
for row in get_log_db().sql(
    qb.from_(t).select(t.creation, t.method).where(t.creation >= "<start>").orderby(t.creation)
):
    print(row)
PY
```

`creation` is in the site's time zone, not in UTC.

Expect "Session Stopped" rows for requests that arrived while the site
was in maintenance mode. They can be written later in a batch, when the
scheduler starts.

### Service users and the Mail account check

After the site opens, read the web server's request log for 403 answers
on API methods. Look at callers that use an API key: other services,
not people.

The new code checks every signed-in request
(`suite.composition.access.require_access`). It refuses a user without a
business Mail account for every method that starts with `mail.` or
`suite.mail.`. A service user has no Mail account. On the first
production window, another service called the spam-scan API as such a
user, and every call answered 403 from the opening until PR #1258. Since
#1258, the spam-scan methods (`suite.mail.api.spamd.` and
`mail.api.spamd.`) are let through. Any other Mail method that a service
user calls is still refused. If one shows up, find the service before
you change the check.

### Calls to methods of the old code

Browser tabs that were open before the update keep the old page code,
and call methods that the new code does not have. Expect these answers
for a while after the opening:

- 417 on `suite.sheets.api.yjs_relay`
- 417 on `suite.drive.api.files.stream_file_content`
- 404 on `POST /api/v2/document/Writer`

They are not a fault. They stop when the person reloads the tab. If
calls to `stream_file_content` continue after a day, look for that
address stored inside documents.

## Report

Write the results to `drive-rehearsal/REPORT.md`, which stays local. For
each step, give pass or fail, the times and the counts. List every bug
found in the local tracker, `drive-rehearsal/context/tracker.md`, with the
next free B-number. End with a go or no-go for production, and what is
still unproven.

## Known open issues

Fixed since the last version of this list:

- **Thumbnail size setting.** `migrate_preview_size_unit` now resets any
  `preview_size` outside 128 to 2048 pixels to 512 (`e84634068`). Still
  record the value after the migrate, and the pixel size of a few
  previews.
- **Videos.** An MP4 whose index is at the end of the file now renders:
  the renderer reads the video through ranged reads (`ea4d230a8`). Videos
  that are damaged, truncated or encrypted still fail, and that is
  expected. HEIC and SVG files get no thumbnail by design: they are not
  in `RENDERABLE_MIMES` (`suite/drive/_core/previews.py`).
- **Share links, composite decks and the first seconds of a new Writer
  document.** Fixed by PRs #1257, #1250 and #1252. Step 17 checks each.
- **Spam-scan calls by a service user.** Fixed by PR #1258 ("Logs and
  errors").

Still open. The next run must check each of these.

- **Expected missing references.** The source has defects from before the
  migration: missing objects, truncated objects, and Sheets that name a
  history snapshot that does not exist. These are on the accepted list or
  are reported by Build. Old Writer versions that name a picture that was
  deleted are now reported as missing (`writer_media_references_missing`).
  These are expected. A missing reference that is not one of these is new,
  and must be explained.
- **Suite Admins who created an item can end at EDIT on it.** The patch
  `suite.drive.patches.grant_admin_creators_edit` runs after Build. For an
  item that a Suite Admin created and holds no grant on, it adds an EDIT
  grant for that admin, and it looks only at what the parent gives. Where
  a group or `$GENERAL` grant on the item itself gives MANAGE, the admin's
  own EDIT grant now wins, so the admin ends at EDIT. Nothing is deleted.
  A follow-up patch must raise such a grant. Until then, count these
  items after the migrate.
- **Read-only mode is not usable on the new code.** In maintenance mode
  with reads allowed, opening a Writer, Sheets or Slides document fails,
  because opening is itself a write. A Writer page that was already open
  accepts typing that it cannot save, and the text is lost on reload.
  Sign-in spins with no message, and no page says the site is read-only.
  During a window, keep the site fully closed: `maintenance_mode` 1 and
  `allow_reads_during_maintenance` 0.
- **The slash menu in the first seconds of a new Writer document.** The
  Image, Video and File entries fail with no message until the editor has
  loaded. A pasted or dropped file is refused with a message (#1252).
- **Link-only viewers.** After #1257, some things still differ for a
  person whose only access is a share link. They are listed in
  [`migration-differences.md`](migration-differences.md).
- **Mail accounts of disabled users keep their Screener folder.** The
  mail server locks such an account, so the Screener move cannot reach
  it. Since PR #1259 the move skips these accounts. If such a user is
  enabled again, run the move for that account:
  `suite.mail.patches.move_screener_to_unscreened_keyword.move_screener`.
