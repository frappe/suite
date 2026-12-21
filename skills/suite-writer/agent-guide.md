# Working on a document as an agent

This guide shows how an agent, or any script, finds, writes, reads and shares a Writer document with no tab open. A write takes Markdown, and a read gives Markdown back.

The steps use `frappectl`.

## The loop

Sign in as the user the agent works for. Ask the user for a frappectl profile of the site. If there is none, ask them to run `frappectl auth login https://suite.example.com` in their own terminal. Pass the profile as `-s <profile>` on every call. History and versions name that user, and the agent beside them.

```sh
frappectl -s <profile> auth whoami
```

The answer names the `site` and the `user`. A GET, PATCH, PUT or DELETE call takes `-X` with that verb. `-f key=value` sends text, and `-F key:=<json>` sends a number, a list, an object, `true` or `false`.

**1. Find home.** `personal` is the user's own Drive. `organization` is the shared one, or `null`.

```sh
frappectl -s <profile> method call -X GET suite.drive.http.routes.roots_discover
```

```json
{ "personal": { "node": "84kgnp5ehu", "title": "My Drive" }, "organization": null }
```

**2. Find a folder or a document.** List a folder, or search by title.

```sh
frappectl -s <profile> method call -X GET suite.drive.http.routes.node_children -f node=<folder node>
frappectl -s <profile> method call -X GET suite.drive.http.routes.view_list -f view=search -f term=plan
```

Both answer rows, shown here with the fields an agent needs. `name` is the node id that every other call takes. A folder has `"kind": "folder"`. A Writer document has `"kind": "document"` and `"mime": "frappe/writer"`. While `next_cursor` is not null, send it as `cursor` for the next rows.

```json
{ "rows": [{ "name": "84n0kmpagb", "title": "Plans", "kind": "folder", "parent_node": "84kgnp5ehu", "mime": null }], "next_cursor": null }
```

**3. Create a document** in a folder. The user needs upload access to it.

```sh
frappectl -s <profile> method call suite.writer.http.routes.document_create -f parent=<folder node> -f title=Plan \
  -f markdown="$(printf '# Plan\n\nShip **today**.')"
```

**4. Read it as Markdown.** frappectl prints the Markdown as one JSON string. Only a signed-in user reads Markdown. A guest on a public link is refused.

```sh
frappectl -s <profile> method call -X GET suite.drive.http.routes.node_get_content -f node=<node> -f format=markdown
```

**5. Replace the body, or append to it.** `mode` is `replace` or `append`. The user needs edit access to the document.

```sh
frappectl -s <profile> method call suite.writer.http.routes.document_write -f node=<node> -f mode=append \
  -f markdown="$(printf '## Later\n\nOne more thing.')"
```

Create and write both answer the document as its row in step 2, and `rev`, the revision that the write made. The row is shown here with the fields an agent needs:

```json
{ "name": "l0e2q0u66a", "title": "Plan", "kind": "document", "parent_node": "84n0kmpagb", "mime": "frappe/writer", "rev": 2 }
```

**6. Share it with a user.** The user needs manage access, which the person who made the document has.

1. Find the person. The answer's `rows` hold every person and group whose name or email contains that text.

   ```sh
   frappectl -s <profile> method call -X GET suite.api.routes.people_get -f q=<their email>
   ```

2. Take `name` from the row whose `kind` is `user` and whose `email` is the same email. That is the user id, and it is not always the email.
3. Share with that id.

   ```sh
   frappectl -s <profile> method call -X PUT suite.drive.http.routes.node_put_grant -f node=<node> -f principal=<user id> -F role:=40
   ```

When no row matches, ask the user.

`role` is a number: `10` read, `20` comment, `40` edit, `50` manage. `0` shuts the user out. On a folder, `30` lets the user add to it. The answer is the share's row:

```json
{ "name": "rp8ttmd9hp", "node": "l0e2q0u66a", "principal": "p3g44i2t8m", "role": 40, "expires_on": null, "has_password": false, "sent_to": null, "person": { "id": "p3g44i2t8m", "full_name": "Aanya", "user_image": null } }
```

## What a write does

- It lands as one change by the signed-in user, the same way a tab's edit does. Open tabs get it live.
- The automatic version follows it.
- A read as HTML (`format=html`, or no `format`) shows it at once, for a guest on a public link too.
- Writer saves the HTML with the document a little later, within about five minutes.
- `append` adds the Markdown after the body. Text that someone is typing at that moment stays.
- `replace` removes every block that the body had and writes the Markdown. Text typed at that moment into a removed block goes with it. A block added at that moment stays.
- `replace` first keeps a version of the document as it stood, named "Before a replace from Markdown". It stays in the document's versions until someone deletes it.
- When no version can be kept, as when the Drive is full, the replace is refused. When the versions are only away for a moment, the document answers as busy.
- `replace` detaches comments. A comment on a removed block is left with no text to point at.
- A heading gets an id of its own, as a typed heading does, so a repeated heading never shares one.
- In a document with tabs, `append` lands at the end of the first tab, and `replace` removes every tab.

## The agent mark

- frappectl marks every call with the agent's name. What the call changes is then stored as the user's, made through that agent.
- An automatic version names the agent when the agent wrote the most of it.
- Drive's answers carry the mark as `agent` on a version, an activity row and a comment. Through frappectl it reads `{ "via": "API", "name": "frappectl (<agent>)" }`. It is `null` for the user's own change.
- A call from a signed-in browser tab is always the user's own.
- A call through Frappe's MCP server is always an agent's, with `"via": "MCP"`. The name comes from the OAuth app that the client registered. Without one, it comes from the client name in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name, as in `{ "via": "MCP", "name": null }`.
- Over MCP, write with the `call_method` tool and a Suite method, such as `suite.writer.http.routes.document_write`. A write as a plain document is refused.
- Frappe's `call_method` tool serves a GET or a POST call. A PATCH, PUT or DELETE call, such as a share, does not work there.

## Markdown

- A write reads headings, paragraphs, bold, italic, links, lists, quotes, rules, tables, pictures by address or by an uploaded file's name, code, and fenced code with a language.
- Name a fenced block's language in full, as `javascript`. A short name such as `js` still colors the code, but the editor's language picker shows it as auto.
- A write keeps all of the Markdown or refuses all of it. Only what shows nothing is left out: an HTML comment, and a link with no text.
- An `append` of Markdown that shows nothing is refused. That is Markdown that is empty, only spaces and line breaks, or only HTML comments.
- A link or raw HTML that the editor cannot hold is refused, such as a `javascript:` link or a `<div>`.
- A `<script>` is never kept. Beside other text it is refused, and as the whole Markdown it shows nothing.
- Task lists and strikethrough are not read. `- [ ]` and `~~` stay as typed.
- One call takes up to 128 KB of Markdown, which is 131072 UTF-8 bytes. Write a longer document in parts: create it, then append.

A read writes Markdown as Writer's Download as Markdown does, with a picture as its address. Written back with `replace`, it makes the same document.

- Markdown has no place for color, underline, highlight, alignment, a mention or a picture's size. A read leaves them out, so a `replace` of a styled document loses them. Use `append` there.
- A table's first row reads as its heading row.
- A read gives the document as it stands when the read arrives, typing in a tab included. It saves nothing and holds up no one's typing.
- A new document with nothing in it reads as an empty answer.

## Pictures

A picture goes into a create or a write by the name that its upload answers.

1. Upload the picture as a private file, and take `name` from the answer:

   ```sh
   frappectl -s <profile> file upload chart.png --private
   ```

2. Name it as the picture's address in the Markdown:

   ```markdown
   ![Costs](<name from step 1>)
   ```

   The call moves the file into the document, and a read names the picture by its new address.

- It takes only a private file that you uploaded and that is not attached to anything. After the call the uploaded file is gone from the site's file list.
- A name that is not a file you uploaded stays in the document as a plain address.
- When the call is refused, the uploaded file stays. Send the call again with the same `name`, or delete the file with `frappectl -s <profile> doc delete File <name>`.

A refused file prints one of these:

- "<name> is not a picture": the file's name is not a picture's. A video cannot go in through Markdown.
- "A document can show only pictures and videos": the file is checked by its type and by its bytes.
- "<name> is not a private, unattached file you uploaded": the file is public, or attached to something. Upload it again with `--private`.

## Limits

One user makes up to 30 creates, 30 writes and 60 Markdown reads a minute. A call past that is refused until the minute ends.

## Refusals

Through frappectl, a refused call prints `error:` and the message only. Find the row whose meaning matches the message.

| Class | Meaning |
| --- | --- |
| `DriveError` | A field is missing or wrong, and the message names it. Nothing was written |
| `DriveNotFound` | The folder or document does not exist for this user, or the item is not a Writer document |
| `DriveForbidden` | The user may not add to the folder or edit the document, or the document is in the trash |
| `DriveLocked` | The item is behind a link password |
| `DriveLinkExpired` | The link that shares the item has expired |
| `DriveConflict` | On create, the title is taken or `parent` is not a folder. On a read, the document is not ready to read |
| `MarkdownRefused` | The document cannot keep the Markdown. Nothing was written |
| `WriteRefused` | The document refuses the write. The same call gets the same answer until the document changes |
| `WriteBusy` | The document is busy. The Markdown is not at fault. Send the same call again |
| `RateLimitExceededError` | The user is past a limit in [Limits](#limits), or the converter gave no answer on a read |
| `RuntimeError` | The site cannot run the converter. Nothing was written |

More on some rows:

- **`DriveError`.** Examples are an empty title, a `mode` other than `replace` or `append`, and a `role` that is not one of the numbers. A `format` that Writer does not export, such as `pdf`, is another.
- **`DriveNotFound`.** A document deleted during the write also answers this.
- **`DriveForbidden`.** A guest who asks for Markdown also gets this.
- **`DriveConflict` on a read.** It answers in each of these cases, and when the item is a folder.
  - A read of a document that is not converted yet asks for its conversion. Read again in a minute.
  - After a change during the read, read again.
  - The HTML is behind while someone types in a tab, or when the converter was busy after a write. That read says `Open the document to refresh its export`. Read again in a moment, or read Markdown, which is always the document as it stands.
- **`MarkdownRefused`.** The document cannot keep part of the Markdown, the Markdown is over 128 KB, or an `append` shows nothing. The converter running out of time or failing on the Markdown also answers this. The same Markdown gets the same answer, so change it or write it in smaller parts.
- **`WriteRefused`.** The message carries the reason that a tab's edit gets, such as `unconverted`, `doc_full` or `paused`. It also answers when no version could be kept before a replace. A write to a document that is not converted yet asks for its conversion, so write again in a minute.
- **`WriteBusy`.** It answers when a version is being restored into the document or was just restored. It also answers when the versions are away for a moment before a replace, or when the converter was busy.
- **`RateLimitExceededError`.** For a limit, wait for the minute to end. For a read, read again in a moment.
- **`RuntimeError`.** Node or the converter's built bundle is missing on the site. A create, a write or a Markdown read gets this. The call is not at fault and gets the same answer until the site is fixed, so tell the person who runs the site. An HTML read that is behind answers `DriveConflict` then, and reading again does not help. Once the site is fixed, the HTML can stay behind until the next write or until a tab opens the document.

## A document that never converts

A document from before live editing is converted before it can be read as Markdown or written. A read, a write or a tab that opens it asks for the conversion. The conversion most often lands within a minute. Until then a read answers "This document is not converted yet", and a write is refused with `unconverted`.

When both still answer that after a few tries a minute apart, stop asking. Either the document cannot be converted and stays read-only, or the site converts nothing right now. More calls change neither.

- The document's HTML still reads. Ask step 4 for `format=html`, and the answer is the body as it was last saved.
- Tell the user. Someone who opens the document in Writer sees which of the two it is, and a System Manager also sees the reason.
- To go on meanwhile, write into a new document, as in step 3, and leave the old one as it is.
