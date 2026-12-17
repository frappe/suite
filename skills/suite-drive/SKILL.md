---
name: suite-drive
description: Find, list, search and upload files in Frappe Suite's Drive. Use when asked to upload a file to Suite, find a folder or file in Suite, or list what a Suite folder holds. A Markdown file meant as a document goes through suite-writer, and an Excel or CSV file meant as a spreadsheet through suite-sheets. Needs a site that runs Frappe Suite.
---

# Drive in Suite

Drive holds the user's folders, files, documents and spreadsheets. Every item is a node, and its `name` is the id every call takes.

## Sign in

Three ways in:

- **frappectl.** `frappectl auth login <site>` signs the user in through their browser. Then call a row's method with the row's HTTP verb:

  ```sh
  frappectl method call -X PUT suite.drive.http.routes.node_put_grant -f node=<node> -f principal=<user id> -F role:=40
  ```

  - `-X` is the row's verb. Pass it on every call: a wrong verb answers "Not permitted".
  - The fields are the call's query and body fields, plus `node` where the path has one. `-f key=value` sends text. `-F key:=<json>` sends a number, a list or an object.
  - frappectl prints the result itself, with no `data` around it.
  - frappectl prints only a refusal's message, not its class or fields. When a step below needs those, use HTTP.
- **HTTP.** An API key of the user you work for, read from the environment. Send both headers on every call, with your own name in the second:

  ```sh
  SITE=https://<the user's Suite site>
  AUTH="Authorization: token $FRAPPE_API_KEY:$FRAPPE_API_SECRET"
  AGENT='X-Frappe-Agent: Claude'
  ```

  The agent header marks what you change as made by you for the user. Without it, the change reads as the user's own. To check the key, `GET $SITE/api/method/frappe.auth.get_logged_user` answers the user's id as `message`.

  Never ask for the key or the secret in the chat, and never use one pasted there. A chat keeps what is typed in it. When a secret was pasted, tell the user to make a new one with **Regenerate secret**. When the variables are empty, ask the user to set `FRAPPE_API_KEY` and `FRAPPE_API_SECRET` in their own terminal and start you from it. They make the key in Suite: Settings, Drive, External access, turn on **Connect file apps**, then **Generate API key**. When that switch is missing, a Suite admin turns on **Let everyone connect file apps** first.
- **MCP.** When the server refuses you, or your MCP tools have no `call_method`, use HTTP. `call_method` serves a GET or a POST call. A PATCH or a PUT call is "Not permitted" there. Below, "call `<method>` with `{...}`" names a method and its arguments: send them to `call_method` as `{"method": "<method>", "args": {...}}`. Call `frappe.auth.get_logged_user` to learn who you act as. An MCP call is always marked as an agent's. The mark takes its name from the OAuth app your client registered, else from the client name your client sends in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name, and people see "Agent for <the user>".

MCP and frappectl can't upload a file to Suite.

Every HTTP answer wraps its result in `data`. Over MCP the result is under `result`.

## Calls

| Task | HTTP | Method |
| --- | --- | --- |
| Find home | `GET /api/suite/drive/roots` | call `suite.drive.http.routes.roots_discover` |
| List a folder | `GET /api/suite/drive/nodes/<folder>/children` | call `suite.drive.http.routes.node_children` with `{"node": "<folder>"}` |
| Search by title | `GET /api/suite/drive/views/search?term=plan` | call `suite.drive.http.routes.view_list` with `{"view": "search", "term": "plan"}` |
| Shared with the user | `GET /api/suite/drive/views/shared` | call `suite.drive.http.routes.view_list` with `{"view": "shared"}` |
| Get one item | `GET /api/suite/drive/nodes/<node>` | call `suite.drive.http.routes.node_get` with `{"node": "<node>"}` |
| Make a folder | `POST /api/suite/drive/nodes` with `{"kind": "folder", "parent_node", "title"}` | call `suite.drive.http.routes.node_create` with the same body |
| Move | `PATCH /api/suite/drive/nodes/<node>` with `{"parent_node": "<folder>"}` | `suite.drive.http.routes.node_patch` with `node` and the same body. Not over MCP |
| Rename | `PATCH /api/suite/drive/nodes/<node>` with `{"title"}` | `suite.drive.http.routes.node_patch` with `node` and the same body. Not over MCP |
| Trash, or take back out | `PATCH /api/suite/drive/nodes/<node>` with `{"state": "Trashed"}`, or `{"state": "Active"}` | `suite.drive.http.routes.node_patch` with `node` and the same body. Not over MCP |
| Share | `PUT /api/suite/drive/nodes/<node>/grants/<user id>` with `{"role": 40}` | `suite.drive.http.routes.node_put_grant` with `node`, `principal` and `role`. Not over MCP |
| Who has access | `GET /api/suite/drive/nodes/<node>/grants` | call `suite.drive.http.routes.node_grants` with `{"node": "<node>"}` |
| What changed, and by whom | `GET /api/suite/drive/nodes/<node>/activity` | call `suite.drive.http.routes.node_activity` with `{"node": "<node>"}` |
| Upload a file | [upload.md](upload.md) | HTTP only |

- Home answers `{"personal": {"node", "title"}, "organization"}`. `personal` is the user's own Drive. `organization` is the shared one, or `null`.
- A list or a view answers `{"rows": [...], "next_cursor"}`. While `next_cursor` is not null, send it back as `cursor` for more rows.
- The main views are `search`, `shared`, `recents`, `favourites` and `trash`. `trash` takes `root`, a node that `roots` answers, such as `?root=<personal node>`.
- `shared` lists what was shared with the user item by item. It leaves out what the user reaches through a folder, such as the organization Drive. Search for those by title.
- In a row, `kind` is `folder`, `file`, `document` or `link`. A document's `mime` says which app owns it: `frappe/writer`, `frappe/sheet` or `frappe/slides`.
- A share takes the person's user id, which is not always their email. `GET /api/suite/people?q=<their email>` answers every person and group whose name or email contains that text. Take `name` from the row whose `kind` is `user` and whose `email` is the same email. When no row is, ask the user. The method is `suite.api.routes.people_get` with `{"q": "<their email>"}`.
- A share's `role` is `10` read, `20` comment, `40` edit or `50` manage, and `0` shuts the user out. On a folder, `30` lets the user add to it.
- Renaming, trashing and moving need edit access, and a move needs the right to add to the new folder too. Sharing needs manage access.
- Taking an item out of the trash needs manage access, or edit access if you trashed it. When its old folder is gone, the call answers `DriveRestoreDestinationRequired`. Send it again as `{"state": "Active", "parent_node": "<folder>"}` to restore into that folder.
- An id that isn't found answers 404. Search by the item's title before you tell the user it's gone.
- A move, rename or trash keeps the item's id.
- When you name an item to the user, link its title to `$SITE/d/<node>`.

These skills don't read or write comments. When asked, tell the user to comment in the browser.

## Ask first

Ask the user before you share an item, lower or remove someone's access, or trash an item, unless they asked for exactly that. For a share, name who gets access and at which role.

## Upload a local file

Follow [upload.md](upload.md). It also turns an uploaded Excel or CSV file into a spreadsheet.

An uploaded `.md` file stays a plain file. To make a Writer document of it, send its text to suite-writer's create call instead.

## When a call is refused

A refusal names its class and a message, in `errors[0]` over HTTP. Over MCP, it comes back as an error with only the message. A 404 and `DriveRestoreDestinationRequired` are in [Calls](#calls), and an upload's refusals are in [upload.md](upload.md).

For a refusal neither names, don't guess and don't send it again. Give the user the call and the message. Never work around `DriveForbidden`. Give the user its message. When access is missing, whoever manages the item can give it. When the item is in the trash, offer to take it out.
