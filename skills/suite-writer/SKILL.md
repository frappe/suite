---
name: suite-writer
description: Create, write and read Frappe Suite Writer documents as Markdown. Use when asked to upload a Markdown file to Suite or turn one into a Suite doc, write a new document, append to or replace a document's text, read a document, or share one. Needs a site that runs Frappe Suite.
---

# Writer documents in Suite

A write takes Markdown, and a read gives Markdown back. Every field, limit and refusal is in [agent-guide.md](agent-guide.md). Read it when a call needs more than this page gives. Its calls use `https://suite.example.com`: put the user's site there.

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
- **MCP.** When the server refuses you, or your MCP tools have no `call_method`, use HTTP. `call_method` serves a GET or a POST call. A PATCH or a PUT call is "Not permitted" there. Below, "call `<method>` with `{...}`" names a method and its arguments: send them to `call_method` as `{"method": "<method>", "args": {...}}`. Call `frappe.auth.get_logged_user` to learn who you act as. An MCP call is always marked as an agent's. The mark takes its name from the OAuth app your client registered, else from the client name your client sends in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name, and people see "Agent for <the user>". A document written as a plain Frappe document is refused, so write only through the methods below.

Every HTTP answer wraps its result in `data`, except the Markdown read, which answers the Markdown itself. Over MCP the result is under `result`.

## Calls

| Task | HTTP | Method |
| --- | --- | --- |
| Find a folder | `GET /api/suite/drive/roots`, then list or search | call `suite.drive.http.routes.roots_discover`. The suite-drive skill lists and searches |
| Create | `POST /api/suite/writer/documents` with `{"parent", "title", "markdown"}` | call `suite.writer.http.routes.document_create` with the same body |
| Append or replace | `POST /api/suite/writer/documents/<node>/body` with `{"markdown", "mode"}` | call `suite.writer.http.routes.document_write` with `{"node": "<node>", "markdown": "...", "mode": "append"}` |
| Read as Markdown | `GET /api/suite/drive/nodes/<node>/content?format=markdown` | `suite.drive.http.routes.node_get_content` with `node` and `format=markdown`. Not over MCP, see [Read over MCP](#read-over-mcp) |
| Share | `PUT /api/suite/drive/nodes/<node>/grants/<user id>` with `{"role": 40}` | `suite.drive.http.routes.node_put_grant` with `node`, `principal` and `role`. Not over MCP |

- `parent` is a folder's node. `mode` is `append` or `replace`.
- Create and write answer the document's row and `rev`. Its `name` is the document's node, which every later call takes.
- When you name a document to the user, link its title to `$SITE/d/<node>`.
- A share takes the person's user id, which is not always their email. `GET /api/suite/people?q=<their email>` answers every person and group whose name or email contains that text. Take `name` from the row whose `kind` is `user` and whose `email` is the same email. When no row is, ask the user. The method is `suite.api.routes.people_get` with `{"q": "<their email>"}`.
- A share's `role` is `10` read, `20` comment, `40` edit or `50` manage. The suite-drive skill moves, renames and trashes.
- These skills don't read or write comments. When asked, tell the user to comment in the browser.

## Ask first

Ask the user before you share a document, unless they asked for that share. Ask before any `replace`, even for a small change, unless they said to replace the text. For a share, name who gets access and at which role.

## Upload a Markdown file

A Markdown file becomes a document through create, not through a Drive upload. An uploaded `.md` file stays a plain file.

1. Find the folder. With no folder named, use the `personal` node that `roots` answers.
2. Read the file's text yourself.
3. Create the document with that text as `markdown`. Make the title the file name without `.md`.
4. One call takes up to 128 KB of Markdown. For a longer file, create with the first part, then `append` each next part. Split at a blank line outside a code block.

When create answers `DriveConflict`, the title is taken: use the `free_title` it names, or ask the user. Over MCP the refusal has only its message and no `free_title`: pick another title or ask.

## Append or replace

- `append` adds after the body. It keeps everything already there. An `append` sent again adds its text again, so after a lost answer, read the Markdown first to see whether it landed. Over MCP, the read in [Read over MCP](#read-over-mcp) may not show it yet, so read the Markdown over HTTP or ask the user before sending again.
- `replace` removes the whole body. Markdown has no place for colour, highlight, mentions or a picture's size, so a replace drops them. Comments on removed text lose their place. Prefer `append` unless the user asks to replace.

There is no find-and-replace. To change a few words, read the Markdown, change it and `replace` with all of it. A replace takes no revision check, so what a person types between your read and your replace is lost. When others may be editing, tell the user. The old text stays in the version "Before a replace from Markdown".

## Read over MCP

MCP can't answer Markdown. Call `suite.writer.http.routes.document` with `{"name": "<content_docname>"}`. `content_docname` is in the document's row, which create, write and `suite.drive.http.routes.node_get` answer. Read its `html`. It can be up to about five minutes behind the last write. Never build a `replace` from it: what it misses would be lost. Over MCP, only `append`, or read the Markdown over HTTP first.

## When a call is refused

A refusal names its class and a message, in `errors[0]` over HTTP. Over MCP, it comes back as an error with only the message: find the row whose meaning matches it. Act on the guide's [Refusals](agent-guide.md#refusals) table. `WriteBusy` asks you to send the same call again, after `retry_ms` when the answer has it. `MarkdownRefused` gets the same answer every time, so change the Markdown.

For a refusal the table doesn't name, don't guess and don't send it again. Give the user the call and the message. Never work around `DriveForbidden`. Give the user its message. When access is missing, whoever manages the item can give it. When the item is in the trash, the suite-drive skill can take it out.
