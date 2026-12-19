---
name: suite-drive
description: Find, list, search, move, share and upload files on a Frappe Suite site's Drive through frappectl, and read or add comments. Use whenever asked to upload a file to Suite, find a folder or file in Suite, list what a Suite folder holds, share an item, or read, add, reply to or resolve comments on a document, spreadsheet or presentation. A Markdown file meant as a document goes through suite-writer. An Excel or CSV file meant as a spreadsheet goes through suite-sheets. Needs a site that runs Frappe Suite.
---

# Drive in Suite

Drive holds the user's folders, files, documents, spreadsheets and presentations. Every item is a node. The node's `name` is the id that every call takes. A user has a personal Drive, and an organization Drive when the site has one.

Read and change nodes with `frappectl`. Use only the methods this file names. A write as a plain Frappe document is refused.

## Connect

When you have Frappe's MCP tools and no `frappectl`, skip this section. Use [Without frappectl](#without-frappectl).

List the frappectl profiles with `frappectl auth list --json`. When the user named a site, take its profile. When only one profile exists, take that one. Otherwise ask the user which one. Pass the profile as `-s <profile>` on every call. Check it first:

```sh
frappectl -s <profile> auth whoami
```

The answer names the `site` and the `user` you act as. If there is no profile, stop. Ask the user to run `frappectl auth login <site>` in their own terminal. Never ask for a password or a key in the chat, because the sign-in happens there.

Call a method from the table in [Calls](#calls) like this:

```sh
frappectl -s <profile> method call -X GET suite.drive.http.routes.node_children -f node=<folder node>
```

- Keep the `-X` that a row shows before its method. A row with no `-X` is a POST, and needs none.
- A wrong verb answers "Not permitted". That is not an access problem.
- `-f key=value` sends text. `-F key:=<json>` sends a number, a list, an object, `true` or `false`.
- frappectl prints the result as JSON.
- A refused call prints `error:` and the message only.
- frappectl sends your agent name itself. Versions and activity then name you beside the user.

## Calls

Every method in this table starts with `suite.drive.http.routes.`, except the one that shows its full name.

| Task | Call | Fields |
| --- | --- | --- |
| Find home | `-X GET roots_discover` | None |
| List a folder | `-X GET node_children` | `node` |
| Search by title | `-X GET view_list` | `view=search`, `term` |
| Shared with the user | `-X GET view_list` | `view=shared` |
| Get one item | `-X GET node_get` | `node` |
| Make a folder | `node_create` | `kind=folder`, `parent_node`, `title` |
| Move | `-X PATCH node_patch` | `node`, `parent_node` |
| Rename | `-X PATCH node_patch` | `node`, `title` |
| Copy | `node_copy` | `node`, `parent_node`, maybe `title` |
| Trash | `-X PATCH node_patch` | `node`, `state=Trashed` |
| Take out of the trash | `-X PATCH node_patch` | `node`, `state=Active` |
| Find a person | `-X GET suite.api.routes.people_get` | `q` |
| Share | `-X PUT node_put_grant` | `node`, `principal`, `role` |
| Stop a share | `-X DELETE node_delete_grant` | `node`, `principal` |
| Who has access | `-X GET node_grants` | `node` |
| What the user may do | `-X GET node_get` | `node`, `expand=access` |
| What changed, and by whom | `-X GET node_activity` | `node` |
| List versions | `-X GET node_versions` | `node` |
| Upload a file | `upload_from_file` | `parent_node`, `file`. See [Upload a local file](#upload-a-local-file) |

- Home answers `{"personal": {"node", "title"}, "organization"}`. `personal` is the user's own Drive. `organization` is the shared one, or `null`.
- A list or a view answers `{"rows": [...], "next_cursor"}`. While `next_cursor` is not null, send it back as `cursor` for more rows.
- The main views are `search`, `shared`, `recents`, `favourites` and `trash`. The `trash` view needs `root`, a node that home answers.
- The `shared` view lists what was shared with the user item by item. It leaves out what the user reaches through a folder, such as the organization Drive. Search for those items by title.
- In a row, `kind` is `folder`, `file`, `document` or `link`. A document's `mime` names its app: `frappe/writer`, `frappe/sheet` or `frappe/slides`.
- A create, a move, a rename, a copy and a trash answer the item's row.
- A move, a rename and a trash keep the item's id.
- A copy is a new item with its own id. It belongs to the user, and it has no shares or old versions. A folder's copy has the items inside it too.
- `expand=access` adds `access` to the item. Its `role` is the user's own role, as a number from [Share](#share). `can_manage` says whether the user may share the item. Trust it over `role`, because a Suite Admin may share without a role.

## Ask first

Ask the user before you share an item, lower or remove access, or trash an item. Skip the question only when the user asked for exactly that. For a share, name who gets access and at which role.

Ask before you delete a comment or tag a person, unless the user asked for that.

Before you change an item, check that it is the one the user named: its owner and its folder. When it is not, or more than one item matches, ask.

## Share

A share takes the person's user id as `principal`. The id is not always their email.

1. Find the person:

   ```sh
   frappectl -s <profile> method call -X GET suite.api.routes.people_get -f q=<their email>
   ```

2. Read the answer's `rows`. They hold every person and group whose name or email contains that text.
3. Take `name` from the row whose `kind` is `user` and whose `email` is the same email.
4. Share with that id:

   ```sh
   frappectl -s <profile> method call -X PUT suite.drive.http.routes.node_put_grant -f node=<node> -f principal=<user id> -F role:=40
   ```

- When no row matches in step 3, ask the user.
- `role` is one of these numbers:
  - `10` read
  - `20` comment
  - `30` add items, for a folder
  - `40` edit
  - `50` manage
- Stopping a share removes that share alone, and answers how many it removed as `count`. Access that a parent folder gives stays.
- `role` `0` is different. It shuts the person out, even from what a parent folder gives. Use it only when the user asks for that.

## Comments

Documents, spreadsheets and presentations take comments. Files and folders do not.

Every method in this table starts with `suite.drive.http.routes.`.

| Task | Call | Fields |
| --- | --- | --- |
| List threads | `-X GET node_threads` | `node` |
| Start a thread | `node_thread_create` | `node`, `anchor`, `text` |
| Reply | `thread_comment_create` | `thread`, `text` |
| Resolve or reopen | `-X PATCH thread_patch` | `thread`, `resolved` |
| Edit a comment | `-X PATCH comment_patch` | `comment`, `text` |
| Delete a comment | `-X DELETE comment_delete` | `comment` |

For example, to start a thread on the whole item:

```sh
frappectl -s <profile> method call suite.drive.http.routes.node_thread_create -f node=<node> -f anchor=document -f text="Can we add a due date?"
```

- A list answers `{"threads": [...]}`. A thread holds `name`, `anchor`, `resolved` and its `comments` in order. A comment holds `name`, `content` and the `person` who wrote it.
- A list gives open and resolved threads. Add `-F resolved:=false` for open threads only.
- Resolve with `-F resolved:=true`, and reopen with `-F resolved:=false`.
- `anchor` is where the thread sits:
  - `document` is the whole item. It works for every kind.
  - `sheets:cell:<cell>!<sheet>` is one cell of a spreadsheet, such as `sheets:cell:B2!Costs`.
- A thread on chosen words of a Writer document cannot be made here. Use `document`, and quote the words in the text.
- Reading threads needs read access. Starting, replying and resolving need comment access (`20`) or more.
- Edit or delete only your own comments, unless the user asks.
- Deleting the last comment of a thread removes the thread.
- To tag a person, put `@[<user id>]` in the text. Find the id as in [Share](#share). The person is told. When the user manages the item and the person has no access, the tag also shares the item with them at `20`. Tag only people the user named.

## Upload a local file

An upload takes two calls. The user needs the right to add items (`30`) to the folder.

1. Upload the file to the site as a private file:

   ```sh
   frappectl -s <profile> file upload costs.xlsx --private
   ```

2. Take `name` from the answer. Move that file into a Drive folder:

   ```sh
   frappectl -s <profile> method call suite.drive.http.routes.upload_from_file -f parent_node=<folder node> -f file=<name from step 1>
   ```

- Step 2 answers the new item's row. Its `name` is the file's node, and its title is the file's name.
- A taken title gets a number after it, such as `costs (2).xlsx`.
- Step 2 takes only a private file that you uploaded and that is not attached to anything. Always pass `--private` in step 1.
- After step 2 the uploaded file is gone from the site's file list. Drive holds it now.
- When step 2 is refused, the uploaded file stays. Fix the cause and run step 2 again with the same `name`. When the user gives up, delete it with `frappectl -s <profile> doc delete File <name>`.
- [reference/upload.md](reference/upload.md) turns an uploaded Excel or CSV file into a spreadsheet.

An uploaded `.md` file stays a plain file. To make a Writer document from it, send its text to the suite-writer skill's create call.

## Traps

- `frappectl file upload` alone does not reach Drive. The file shows in Drive only after step 2 of [Upload a local file](#upload-a-local-file).
- A rename, a move and a trash need edit access. A move also needs the right to add to the new folder. A share needs manage access.
- Taking an item out of the trash needs manage access, or edit access if you trashed it.
- When the item's old folder is gone, taking it out of the trash is refused. Send the call again with `-f parent_node=<folder node>` to restore into that folder. When the old folder is still there, `parent_node` is refused: restore first, then move.
- An id that is not found does not mean the item is gone. Search by the item's title before you tell the user.
- Do not guess at a refusal that this file does not explain, and do not send the call again, because a guessed fix can change what the user did not ask for. Give the user the call and the message.
- Never work around a refusal about access. Give the user its message. The person who manages the item can give access.
- When a call is refused because the item is in the trash, offer to take it out.

## Without frappectl

Frappe's MCP `call_method` tool takes `{"method": "<method>", "args": {...}}`, and answers under `result`. `<method>` is the method's full name, without `-X` and its verb. `<site>` is the address of the site the MCP server names. It serves the GET and POST rows only. A PATCH, PUT or DELETE row is "Not permitted" there. It cannot upload a file.

## Report

Tell the user what you did. Link each item's title to `<site>/d/<node>`. `<site>` is the `site` that `auth whoami` answers.
