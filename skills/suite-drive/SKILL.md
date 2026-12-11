---
name: suite-drive
description: Find, list, search and upload files in Frappe Suite's Drive. Use when asked to upload a file to Suite, find a folder or file in Suite, or list what a Suite folder holds. A Markdown file meant as a document goes through suite-writer, and an Excel or CSV file meant as a spreadsheet through suite-sheets.
---

# Drive in Suite

Drive holds the user's folders, files, documents and spreadsheets. Every item is a node, and its `name` is the id every call takes.

## Sign in

Use HTTP with an API key. It works for every Suite user. MCP's `call_method` works only for a System User.

- **HTTP.** An API key of the user you work for. Send both headers on every call, with your own name in the second:

  ```sh
  SITE=https://<the user's Suite site>
  AUTH='Authorization: token <api_key>:<api_secret>'
  AGENT='X-Frappe-Agent: Claude'
  ```

  The agent header marks what you change as made by you for the user. Without it, the change reads as the user's own.
- **MCP, as a System User.** Frappe's MCP server gives the `call_method` tool only to a System User, and a Suite user is not one. When your MCP tools have no `call_method`, use HTTP. Call it with `{"method": "<method>", "args": {...}}`. An MCP call is always marked as an agent's. The mark takes its name from the OAuth app your client registered, else from the client name your client sends with each call, else `MCP`.

Every HTTP answer wraps its result in `data`. Over MCP the result is under `result`.

## Calls

| Task | HTTP | MCP `method` and `args` |
| --- | --- | --- |
| Find home | `GET /api/suite/drive/roots` | `suite.drive.http.routes.roots_discover` |
| List a folder | `GET /api/suite/drive/nodes/<folder>/children` | `suite.drive.http.routes.node_children`, `{"node": "<folder>"}` |
| Search by title | `GET /api/suite/drive/views/search?term=plan` | `suite.drive.http.routes.view_list`, `{"view": "search", "term": "plan"}` |
| Get one item | `GET /api/suite/drive/nodes/<node>` | `suite.drive.http.routes.node_get`, `{"node": "<node>"}` |
| Upload a file | [upload.md](upload.md) | HTTP only |

- Home answers `{"personal": {"node", "title"}, "organization"}`. `personal` is the user's own Drive. `organization` is the shared one, or `null`.
- A list or a search answers `{"rows": [...], "next_cursor"}`. While `next_cursor` is not null, send it back as `cursor` for more rows.
- In a row, `kind` is `folder`, `file`, `document` or `link`. A document's `mime` says which app owns it: `frappe/writer`, `frappe/sheet` or `frappe/slides`.
- Open any item in a browser at `$SITE/d/<node>`.

Sharing, renaming and trashing are HTTP only. The suite-writer, suite-sheets and suite-slides guides show them.

## Upload a local file

Follow [upload.md](upload.md). It also turns an uploaded Excel or CSV file into a spreadsheet.

An uploaded `.md` file stays a plain file. To make a Writer document of it, send its text to suite-writer's create call instead.
