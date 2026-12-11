# Upload a file, then import it

An upload puts a local file's bytes in a Drive folder as a file. It takes HTTP: MCP can't carry a file's bytes. The calls use `SITE`, `AUTH` and `AGENT` from [SKILL.md](SKILL.md). The user needs upload access to the folder.

## 1. Open the upload

`size` is the file's exact size in bytes, such as `wc -c < costs.xlsx` gives. `filename` is checked against the titles already in the folder.

```sh
curl -X POST $SITE/api/suite/drive/uploads -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' \
  -d '{"parent_node": "<folder node>", "filename": "costs.xlsx", "size": 48213}'
```

The answer names how the bytes go, in `mode`:

```json
{ "data": { "upload_id": "u7c2kq0p9d", "mode": "chunked" } }
```

## 2. Send the bytes

**When `mode` is `chunked`,** send the file to Suite. One call takes up to 16 MiB:

```sh
curl -X PUT "$SITE/api/suite/drive/uploads/<upload_id>/chunk?offset=0" -H "$AUTH" -H "$AGENT" \
  -H 'Content-Type: application/octet-stream' --data-binary @costs.xlsx
```

```json
{ "data": { "upload_id": "u7c2kq0p9d", "received": 48213 } }
```

For a larger file, send it in parts of up to 16 MiB each. Start with `OFFSET=0`. Send the part that starts at `OFFSET`, then set `OFFSET` to the `received` the call answered. Stop when `received` is the file's size:

```sh
tail -c +$((OFFSET + 1)) costs.xlsx | head -c 16777216 | curl -X PUT "$SITE/api/suite/drive/uploads/<upload_id>/chunk?offset=$OFFSET" \
  -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/octet-stream' --data-binary @-
```

**When `mode` is `direct`,** the answer also has `url` and `fields`. Post the file straight to that `url`, with every field first and the file last. This call goes to storage, not to Suite, so it takes no `AUTH` or `AGENT` header. Then finish as in step 3.

```sh
curl -X POST "<url>" --form-string "<field>=<value>" --form-string "<field>=<value>" -F "file=@costs.xlsx"
```

## 3. Finish

```sh
curl -X POST $SITE/api/suite/drive/uploads/<upload_id>/finish -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' \
  -d '{"parent_node": "<folder node>", "title": "costs.xlsx"}'
```

`title` names the new file: give the same as `filename`. The answer is the new file's row. Its `name` is the file's node.

## Import it as a spreadsheet

An uploaded `.xlsx` or `.csv` file turns into a Sheets spreadsheet. Name the file's node as `from_node`:

```sh
curl -X POST $SITE/api/suite/drive/nodes -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' \
  -d '{"parent_node": "<folder node>", "title": "costs", "kind": "document", "content_doctype": "Sheet", "from_node": "<file node>"}'
```

Over MCP, a System User can make the same import with `suite.drive.http.routes.node_create` and those fields as `args`. It works on a file already in Drive.

- Give the title without the file's extension, as a person importing it does.
- The answer is the new spreadsheet's row. Its `name` is the spreadsheet's node.
- Every worksheet becomes a sheet, with its values, formulas, number formats, merges and styles. Charts and conditional formats are left out.
- The file stays in the folder as it was. Move it to the trash if the user wants only the spreadsheet: `PATCH $SITE/api/suite/drive/nodes/<file node>` with `{"state": "Trashed"}`.
- The import runs in the same call. A read right after it can answer `WriteBusy` while the new spreadsheet converts. Read again in a minute. It takes a file of up to 40 MiB and 2,000,000 cells, and refuses a larger one with a message that says so. Only `.xlsx` and `.csv` are read: save an old `.xls` file as `.xlsx` first.
- Writer has no import. Send a Markdown file's text to suite-writer's create call.

## Refusals

A refusal names its class and a message, in `errors[0]`.

| Class | Meaning |
| --- | --- |
| `DriveConflict` | The title is taken in the folder, and `free_title` names one that is free. Or the import's `from_node` is not an active file |
| `DriveFileTooLarge` | The file is over the site's size limit for one file |
| `DriveOverQuota` | The Drive has no room for the file |
| `DriveForbidden` | The user may not add to the folder |
| `DriveNotFound` | The folder or the upload does not exist for this user. An upload left unfinished expires after a day: start again from step 1 |
