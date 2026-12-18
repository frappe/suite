---
name: suite-writer
description: Create, write and read Frappe Suite Writer documents as Markdown through frappectl. Use when asked to upload a Markdown file to Suite or turn one into a Suite doc, write a new document, append to or replace a document's text, read a document, or share one. Needs a site that runs Frappe Suite.
---

# Writer documents in Suite

A Writer document is a node in Drive. The node's `name` is the id that every call takes. A write takes Markdown, and a read gives Markdown back.

Read and change documents with `frappectl`. Use only the methods this file names. A write as a plain Frappe document is refused.

## 1. Connect

Ask the user for a frappectl profile of their Suite site. Pass it as `-s <p>` on every call. Check it first:

```sh
frappectl -s <p> auth whoami
```

The answer names the `site` and the `user` you act as. If there is no profile, stop. Ask the user to run `frappectl auth login <site>` in their own terminal. Never ask for a password or a key in the chat.

Call a method from the table in [Calls](#2-calls) like this:

```sh
frappectl -s <p> method call suite.writer.http.routes.document_create -f parent=<folder node> -f title=Plan -f markdown="$(cat plan.md)"
```

- Pass `-X` with the verb in the Verb column. A POST row needs no `-X`.
- A wrong verb answers "Not permitted". That is not an access problem.
- `-f key=value` sends text. `-F key:=<json>` sends a number, a list, an object, `true` or `false`.
- frappectl prints the result as JSON.
- A refused call prints `error:` and the message only.
- frappectl sends your agent name itself. Versions and activity then name you beside the user.

## 2. Calls

| Task | Method | Verb | Fields |
| --- | --- | --- | --- |
| Find home | `suite.drive.http.routes.roots_discover` | GET | None |
| Create | `suite.writer.http.routes.document_create` | POST | `parent`, `title`, `markdown` |
| Append or replace | `suite.writer.http.routes.document_write` | POST | `node`, `markdown`, `mode` |
| Read as Markdown | `suite.drive.http.routes.node_get_content` | GET | `node`, `format=markdown` |
| Find a person | `suite.api.routes.people_get` | GET | `q` |
| Share | `suite.drive.http.routes.node_put_grant` | PUT | `node`, `principal`, `role` |

- `parent` is a folder's node. Home answers the user's own Drive as `personal.node`.
- `mode` is `append` or `replace`.
- Create and write answer the document's row and `rev`. The row's `name` is the document's node.
- The Markdown read prints the Markdown as one JSON string.
- A share takes a user id as `principal` and a number as `role`. The suite-drive skill gives the steps.
- The suite-drive skill also lists, searches, moves, renames and trashes.
- When you name a document to the user, link its title to `<site>/d/<node>`. `<site>` is the `site` that `auth whoami` answers.

[agent-guide.md](agent-guide.md) holds every field, limit and refusal. Read it when a call needs more than this file gives. When you cannot open the file, run `frappectl -s <p> skill show suite/suite-writer --file agent-guide.md`.

Comments go through the suite-drive skill's Comments section. Use the anchor `document`. A thread on chosen words cannot be made there, so quote the words in the comment.

## 3. Ask first

Ask the user before you share a document, unless they asked for that share. For a share, name who gets access and at which role.

Before you change a document, check that it is the one the user named: its owner and its folder. When it is not, or more than one document matches, ask.

Ask before any `replace`, even for a small change, unless the user said to replace the text.

## 4. Upload a Markdown file

A Markdown file becomes a document through create, not through a Drive upload. An uploaded `.md` file stays a plain file.

1. Find the folder. If the user named no folder, use `personal.node` from home.
2. Read the file's text yourself.
3. Create the document with that text as `markdown`. Make the title the file name without `.md`.
4. If the text is over 128 KB, create the document with the first part.
5. `append` each next part.

Split a long text at a blank line outside a code block.

When create answers "That name is taken in this folder", pick another title or ask the user.

## 5. Append or replace

- `append` adds after the body. It keeps everything already there.
- `replace` removes the whole body. Prefer `append` unless the user asks to replace.
- There is no find-and-replace. To change a few words, read the Markdown, change it, and `replace` with all of it.
- The text from before a replace stays in the version "Before a replace from Markdown".

## 6. Traps

- An `append` sent twice adds its text twice. After a lost answer, read the Markdown before you send it again.
- Markdown has no place for color, highlight, mentions or a picture's size. A `replace` drops them.
- A `replace` leaves comments on removed text with no place.
- A `replace` takes no revision check. What a person types between your read and your replace is lost. When others may be editing, tell the user first.
- A refusal about the Markdown gets the same answer every time. Change the Markdown.
- A refusal that says the document is busy asks for the same call again in a moment.
- Do not guess at a refusal that the guide's [Refusals](agent-guide.md#refusals) table does not explain. Give the user the call and the message.
- Never work around a refusal about access. Give the user its message. The person who manages the item can give access.
- When the item is in the trash, the suite-drive skill can take it out.

## 7. Without frappectl

- **MCP.** Frappe's `call_method` tool takes `{"method": "<method>", "args": {...}}`, and answers under `result`. It serves the GET and POST rows only, so a share does not work there. It cannot answer Markdown. See [Read over MCP](#read-over-mcp).
- **HTTP.** The guide's [Over HTTP](agent-guide.md#over-http) section gives the sign-in and the path of every row.

### Read over MCP

1. Take `content_docname` from the document's row. Create, write and `suite.drive.http.routes.node_get` answer that row.
2. Call `suite.writer.http.routes.document` with `{"name": "<content_docname>"}`.
3. Read its `html`.

The `html` can be about five minutes behind the last write. Never build a `replace` from it, because what it misses would be lost. Over MCP, use only `append`. The `html` may not show a lost `append` yet, so ask the user before you send it again.
