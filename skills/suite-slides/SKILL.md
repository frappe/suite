---
name: suite-slides
description: Create, read and edit Frappe Suite Slides presentations. Use when asked to make a presentation or slides in Suite, add slides, change a slide, put a picture on a slide, read a presentation, or share one. Needs a site that runs Frappe Suite.
---

# Slides presentations in Suite

A write takes a presentation's slides as JSON, and a read gives the same JSON back. Every field, layout, limit and refusal is in [agent-guide.md](agent-guide.md). Read it when a call needs more than this page gives. Its calls use `https://suite.example.com`: put the user's site there.

## Sign in

Three ways in:

- **frappectl.** `frappectl auth login <site>` signs the user in through their browser. Then call a row's method with the row's HTTP verb:

  ```sh
  frappectl method call -X PUT suite.drive.http.routes.node_put_grant -f node=<node> -f principal=<user id> -F role:=40
  ```

  - `-X` is the row's verb. Pass it on every call: a wrong verb answers "Not permitted".
  - The fields are the call's query and body fields, plus `node` and `slide_id` where the path has them. `-f key=value` sends text. `-F key:=<json>` sends a number, a list or an object.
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
- **MCP.** When the server refuses you, or your MCP tools have no `call_method`, use HTTP. `call_method` serves a GET or a POST call. A PATCH or a PUT call is "Not permitted" there. Below, "call `<method>` with `{...}`" names a method and its arguments: send them to `call_method` as `{"method": "<method>", "args": {...}}`. Call `frappe.auth.get_logged_user` to learn who you act as. An MCP call is always marked as an agent's. The mark takes its name from the OAuth app your client registered, else from the client name your client sends in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name, and people see "Agent for <the user>". A presentation written as a plain Frappe document is refused, so write only through the methods below.

MCP and frappectl can't upload a file to Suite.

Every HTTP answer wraps its result in `data`, except the template list and a picture upload, which answer under `message`. Over MCP the result is under `result`.

## Calls

Over MCP, call `suite.slides.http.routes.<method>` with the HTTP body, plus `node` and `slide_id` where the path has them. A cell that starts with "call" names the full method.

| Task | HTTP | Method |
| --- | --- | --- |
| Find a folder | `GET /api/suite/drive/roots`, then list or search | call `suite.drive.http.routes.roots_discover`. The suite-drive skill lists and searches |
| Create | `POST /api/suite/slides/presentations` with `{"parent", "title", "slides", "template"}` | `presentation_create` |
| Read | `GET /api/suite/slides/presentations/<node>` | `presentation_read` |
| Add or replace slides | `POST /api/suite/slides/presentations/<node>/slides` with `{"mode", "slides"}` | `presentation_write` |
| Change one slide | `POST /api/suite/slides/presentations/<node>/slides/<slide id>` with `{"slide"}` | `presentation_slide_write` |
| List templates | `GET /api/method/suite.slides.doctype.presentation.presentation.get_templates` | call `suite.slides.doctype.presentation.presentation.get_templates` |
| Upload a picture or video | `POST /api/method/suite.slides.api.media.add` as a form | HTTP only |
| Share | `PUT /api/suite/drive/nodes/<node>/grants/<user id>` with `{"role": 40}` | `suite.drive.http.routes.node_put_grant` with `node`, `principal` and `role`. Not over MCP |

- `slides` is a list of one or more slides, in the order they show. `template` is optional, `Light` when left out.
- `mode` is `append` or `replace`.
- Create and each write answer the presentation's row and `rev`. Its `name` is the presentation's node, which every later call takes. Its `content_docname` is what a picture upload takes.
- A read answers `{"slides": [...]}`, each slide and element with its `id`. A text element holds its words as HTML in `content`. To tell the user what a presentation says, take each slide's texts in order and drop the tags.
- When you name a presentation to the user, link its title to `$SITE/d/<node>`.
- A share takes the person's user id, which is not always their email. `GET /api/suite/people?q=<their email>` answers every person and group whose name or email contains that text. Take `name` from the row whose `kind` is `user` and whose `email` is the same email. When no row is, ask the user. The method is `suite.api.routes.people_get` with `{"q": "<their email>"}`.
- A share's `role` is `10` read, `20` comment, `40` edit or `50` manage. The suite-drive skill moves, renames and trashes.
- These skills don't read or write comments. When asked, tell the user to comment in the browser.

## Ask first

Ask the user before you share a presentation, unless they asked for that share. Ask before a `replace` that drops slides the user didn't name. A `replace` that sends every slide back, such as a reorder, needs no ask. For a share, name who gets access and at which role.

## Make slides from layouts

Build each slide from a layout. A layout slide names the layout's number and gives its words, and the slide takes the layout's places, fonts and colours:

```json
{ "layout": 6, "texts": ["Goals", ["Ship the editor", "Hire two people"]] }
```

The Light and Dark templates hold these layouts:

| `layout` | `texts` |
| --- | --- |
| `1` | None: a blank slide |
| `2` | A title, in the middle |
| `3` | A title and a subtitle, in the middle |
| `4` | A title, on the left |
| `5` | A title and a subtitle, on the left |
| `6` | A title, and a list of points |
| `7` | A title on the left half. `picture` fills the right half |

- `texts` fill the layout's texts in order. Each is plain words, or a list of words for points.
- A text left out, `null` or `""` leaves its element out.
- Another template's layouts are its slides in order. The guide's [Layouts](agent-guide.md#layouts) shows how to read them.
- For what no layout makes, such as shapes, arrows or tables, write raw slide JSON. The guide's [Raw slides](agent-guide.md#raw-slides) gives every field.

## Edit a presentation

- To add slides, `append` them. They go after the last slide, and every slide already there stays. An `append` sent again adds its slides again, so after a lost answer, read first.
- To put a slide in a given place, or to reorder slides, read the presentation, change the list and `replace` with all of it. The slides you send back keep their ids, and the version "Before a replace from JSON" keeps the old order. The list can mix slides read back as JSON with new layout slides.
- To change one slide, write that slide alone. It keeps only what you send, so read the presentation, change the slide's JSON and send the whole slide back. Keep the ids and `refId`s: Magic Move and connectors hold on to them. A one-slide write keeps no version.
- `replace` removes every slide and writes the new ones. It first keeps a version named "Before a replace from JSON". Use it to redo the presentation or to place slides, as above.

## Put a picture on a slide

1. Create the presentation, and take `content_docname` from the answer.
2. Upload the file to it, over HTTP:

   ```sh
   curl -X POST $SITE/api/method/suite.slides.api.media.add -H "$AUTH" -H "$AGENT" -F docname=<content_docname> -F file=@chart.png
   ```

   The answer's `message.file_url` is the picture's id.
3. Name the id as layout 7's `picture`, or as a raw picture's `src`. For a picture on a slide that isn't the last, create that slide as layout 7 with no `picture`, then change that slide once the picture is up.

Over MCP, a file's bytes can't be sent. Make the slides there, and tell the user a picture needs HTTP.

## When a call is refused

A refusal names its class and a message, in `errors[0]` over HTTP. Over MCP, it comes back as an error with only the message: find the row whose meaning matches it. Act on the guide's [Refusals](agent-guide.md#refusals) table. `WriteBusy` asks you to send the same call again, after `retry_ms` when the answer has it. `SlidesRefused` names the slide, the element and the field at fault, and gets the same answer every time, so change the slides. A picture upload's refusal is Frappe's: read its `exception`.

For a refusal the table doesn't name, don't guess and don't send it again. Give the user the call and the message. Never work around `DriveForbidden`. Give the user its message. When access is missing, whoever manages the item can give it. When the item is in the trash, the suite-drive skill can take it out.
